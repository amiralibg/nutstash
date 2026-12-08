import {
  captureItem,
  deleteItem,
  getArea,
  getItem,
  getProject,
  listAreas,
  listOpenProjects,
  updateItem,
  type Item,
} from "@nutstash/db";
import { Composer } from "grammy";
import { learnFromCorrection, triageText } from "../../services/triage.js";
import { cbPattern } from "../callbacks.js";
import { attachmentLabel, forwardSourceRef, originName } from "../forward.js";
import type { BotContext } from "../context.js";
import { t, tPlain } from "../i18n/index.js";
import {
  areaMenu,
  captureKeyboard,
  captureText,
  projectMenu,
  UNDO_WINDOW_MS,
  loadItemView,
} from "../keyboards.js";

export const capture = new Composer<BotContext>();

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const now = (ctx: BotContext) => ctx.deps.now?.() ?? new Date();
const canUndo = (ctx: BotContext, item: Item) =>
  now(ctx).getTime() - item.createdAt.getTime() < UNDO_WINDOW_MS;

const viewOf = (ctx: BotContext, item: Item) => loadItemView(ctx.deps.db, ctx.user, item, now(ctx));

async function showCapture(ctx: BotContext, item: Item) {
  const view = await viewOf(ctx, item);
  await ctx.editMessageText(captureText(view), {
    parse_mode: "HTML",
    reply_markup: captureKeyboard(view, { showUndo: canUndo(ctx, item) }),
  });
}

/** Loads the item named in the callback data, or tells the user it is gone. */
async function itemFromMatch(ctx: BotContext): Promise<Item | undefined> {
  const id = Number(ctx.match?.[1]);
  const item = await getItem(ctx.deps.db, ctx.user.id, id);
  if (!item) await ctx.answerCallbackQuery({ text: t("error.itemGone") });
  return item;
}

// Any message becomes an item: text, captions, and forwards from anywhere.
capture.on("message", async (ctx, next) => {
  const message = ctx.message;
  const origin = message.forward_origin;
  const text = message.text ?? message.caption;
  if (!origin && text?.startsWith("/")) return next();

  const label = attachmentLabel(message);
  const fromName = origin ? originName(origin) : undefined;
  let rawText = text;
  if (!rawText && label) {
    rawText = fromName
      ? capitalize(tPlain("capture.attachment", { label, from: fromName }))
      : tPlain("capture.attachmentOwn", { label });
  }
  if (!rawText) return next(); // service messages and the like

  const fields = await triageText(ctx.deps.db, ctx.user, rawText, now(ctx));
  // During the evening shutdown, captures are tagged so the morning can find them.
  const action = ctx.user.pendingAction;
  if (action?.kind === "shutdown" && new Date(action.expiresAt) > now(ctx)) {
    fields.tags = [...(fields.tags ?? []), "evening"];
  }
  const item = await captureItem(ctx.deps.db, ctx.user.id, {
    rawText,
    fields,
    source: origin ? "forward" : "telegram",
    sourceRef: origin
      ? forwardSourceRef(message, origin)
      : { chatId: ctx.chat.id, messageId: message.message_id },
  });
  const view = await viewOf(ctx, item);
  const reply = await ctx.reply(captureText(view), {
    parse_mode: "HTML",
    reply_markup: captureKeyboard(view, { showUndo: true }),
    reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true },
    link_preview_options: { is_disabled: true },
  });
  await updateItem(ctx.deps.db, ctx.user.id, item.id, { botMessageId: reply.message_id });

  // Background work. A failure here must never lose the capture.
  const { jobs, logger } = ctx.deps;
  if (!jobs) return;
  const job = { itemId: item.id, userId: ctx.user.id };
  try {
    await jobs.dropUndo({ ...job, chatId: ctx.chat.id, messageId: reply.message_id });
    if (ctx.user.aiEnabled) await jobs.triageItem(job);
  } catch (err) {
    logger.error({ err, itemId: item.id }, "could not enqueue background jobs");
  }
});

capture.callbackQuery(cbPattern.areaMenu, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const areas = await listAreas(ctx.deps.db, ctx.user.id);
  await ctx.editMessageReplyMarkup({ reply_markup: areaMenu(item.id, areas) });
  await ctx.answerCallbackQuery({ text: t("menu.pickArea") });
});

capture.callbackQuery(cbPattern.setArea, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const area = await getArea(ctx.deps.db, ctx.user.id, Number(ctx.match[2]));
  if (!area) return ctx.answerCallbackQuery({ text: t("error.itemGone") });

  // A project from another area no longer fits.
  const project = item.projectId
    ? await getProject(ctx.deps.db, ctx.user.id, item.projectId)
    : undefined;
  const projectId = project?.areaId === area.id ? project.id : null;
  const updated = await updateItem(ctx.deps.db, ctx.user.id, item.id, {
    areaId: area.id,
    projectId,
    confirmed: true,
  });
  await learnFromCorrection(ctx.deps.db, ctx.user.id, item.title, area.id, projectId);
  if (updated) await showCapture(ctx, updated);
  await ctx.answerCallbackQuery();
});

capture.callbackQuery(cbPattern.projectMenu, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const projects = await listOpenProjects(ctx.deps.db, ctx.user.id);
  await ctx.editMessageReplyMarkup({ reply_markup: projectMenu(item.id, projects) });
  await ctx.answerCallbackQuery({
    text: projects.length > 0 ? t("menu.pickProject") : t("menu.noProjects"),
  });
});

capture.callbackQuery(cbPattern.setProject, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const projectId = Number(ctx.match[2]);
  const project = projectId ? await getProject(ctx.deps.db, ctx.user.id, projectId) : undefined;
  if (projectId && !project) return ctx.answerCallbackQuery({ text: t("error.itemGone") });

  // Picking a project also moves the item to that project's area.
  const updated = await updateItem(ctx.deps.db, ctx.user.id, item.id, {
    projectId: project?.id ?? null,
    ...(project && { areaId: project.areaId }),
    confirmed: true,
  });
  if (updated?.areaId) {
    await learnFromCorrection(
      ctx.deps.db,
      ctx.user.id,
      item.title,
      updated.areaId,
      updated.projectId,
    );
  }
  if (updated) await showCapture(ctx, updated);
  await ctx.answerCallbackQuery();
});

capture.callbackQuery(cbPattern.kind, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const kind = item.kind === "note" ? "task" : "note";
  const updated = await updateItem(ctx.deps.db, ctx.user.id, item.id, { kind });
  if (updated) await showCapture(ctx, updated);
  await ctx.answerCallbackQuery({
    text: t(kind === "note" ? "capture.nowNote" : "capture.nowTask"),
  });
});

capture.callbackQuery(cbPattern.back, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  await showCapture(ctx, item);
  await ctx.answerCallbackQuery();
});

capture.callbackQuery(cbPattern.undo, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  if (!canUndo(ctx, item)) {
    await showCapture(ctx, item); // drops the stale Undo button
    return ctx.answerCallbackQuery({ text: t("capture.undoExpired") });
  }
  await deleteItem(ctx.deps.db, ctx.user.id, item.id);
  await ctx.editMessageText(t("capture.undone"));
  await ctx.answerCallbackQuery();
});
