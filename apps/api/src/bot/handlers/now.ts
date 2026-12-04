import {
  completeItem,
  dropItem,
  getArea,
  getItem,
  getProject,
  setDayEnergy,
  setPendingAction,
  skipItem,
  snoozeItem,
  splitItem,
  type Item,
} from "@nutstash/db";
import type { Reason } from "@nutstash/shared";
import { Composer, InlineKeyboard } from "grammy";
import { formatDue } from "../../services/format.js";
import { parentOf, pickNext, snoozeUntil, today } from "../../services/now.js";
import { nowCb, nowPattern, type SnoozeOption } from "../callbacks.js";
import type { BotContext } from "../context.js";
import { t } from "../i18n/index.js";
import { nextKeyboard, praise, snoozeKeyboard, taskKeyboard, taskText } from "../views/task.js";

export const now = new Composer<BotContext>();

const clock = (ctx: BotContext) => ctx.deps.now?.() ?? new Date();
const PENDING_MINUTES = 15;

export async function renderTask(ctx: BotContext, item: Item, reasons: Reason[]) {
  const { db } = ctx.deps;
  const [parent, area, project] = await Promise.all([
    parentOf(db, ctx.user.id, item),
    item.areaId ? getArea(db, ctx.user.id, item.areaId) : undefined,
    item.projectId ? getProject(db, ctx.user.id, item.projectId) : undefined,
  ]);
  const card = {
    item,
    reasons,
    parent,
    area,
    project,
    timezone: ctx.user.timezone,
    now: clock(ctx),
  };
  return { text: taskText(card), reply_markup: taskKeyboard(card) };
}

/** Show the best next task, either as a new message or in place of the current one. */
export async function showNext(ctx: BotContext, mode: "reply" | "edit", avoidId?: number) {
  const pick = await pickNext(ctx.deps.db, ctx.user, clock(ctx), avoidId);
  const view = pick ? await renderTask(ctx, pick.item, pick.reasons) : { text: t("now.empty") };
  const options = {
    parse_mode: "HTML" as const,
    ...("reply_markup" in view && { reply_markup: view.reply_markup }),
  };
  if (mode === "edit") await ctx.editMessageText(view.text, options);
  else await ctx.reply(view.text, options);
  return pick;
}

async function itemFromMatch(ctx: BotContext): Promise<Item | undefined> {
  const item = await getItem(ctx.deps.db, ctx.user.id, Number(ctx.match?.[1]));
  if (!item) await ctx.answerCallbackQuery({ text: t("error.itemGone") });
  return item;
}

now.command("now", async (ctx) => {
  const energy = ctx.match.trim().toLowerCase();
  const level = energy === "medium" ? "med" : energy;
  if (level === "low" || level === "med" || level === "high") {
    await setDayEnergy(ctx.deps.db, ctx.user.id, today(ctx.user, clock(ctx)), level);
  }
  await showNext(ctx, "reply");
});

now.callbackQuery(nowPattern.next, async (ctx) => {
  await showNext(ctx, "edit");
  await ctx.answerCallbackQuery();
});

now.callbackQuery(nowPattern.done, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const { parent } = await completeItem(ctx.deps.db, ctx.user.id, item.id, clock(ctx));
  const lines = [praise(), t("done.title", { title: item.title })];
  if (parent) lines.push("", t("done.parent", { title: parent.title }));
  await ctx.editMessageText(lines.join("\n"), { parse_mode: "HTML", reply_markup: nextKeyboard() });
  await ctx.answerCallbackQuery();
});

now.callbackQuery(nowPattern.skip, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  await skipItem(ctx.deps.db, ctx.user.id, item.id);
  const pick = await showNext(ctx, "edit", item.id);
  await ctx.answerCallbackQuery(pick?.item.id === item.id ? { text: t("skip.onlyOne") } : {});
});

now.callbackQuery(nowPattern.snoozeMenu, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  await ctx.editMessageReplyMarkup({ reply_markup: snoozeKeyboard(item.id) });
  await ctx.answerCallbackQuery({ text: t("snooze.ask") });
});

now.callbackQuery(nowPattern.back, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const view = await renderTask(ctx, item, []);
  await ctx.editMessageReplyMarkup({ reply_markup: view.reply_markup });
  await ctx.answerCallbackQuery();
});

now.callbackQuery(nowPattern.snooze, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const until = snoozeUntil(ctx.match[2] as SnoozeOption, ctx.user, clock(ctx));
  await snoozeItem(ctx.deps.db, ctx.user.id, item.id, until);
  await ctx.answerCallbackQuery({
    text: t("snooze.done", { when: formatDue(until, ctx.user.timezone, clock(ctx)) }),
  });
  await showNext(ctx, "edit", item.id);
});

now.callbackQuery(nowPattern.notThisWeek, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  await snoozeItem(ctx.deps.db, ctx.user.id, item.id, snoozeUntil("week", ctx.user, clock(ctx)));
  await ctx.answerCallbackQuery();
  await showNext(ctx, "edit", item.id);
});

now.callbackQuery(nowPattern.letGo, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  await dropItem(ctx.deps.db, ctx.user.id, item.id);
  await ctx.editMessageText(`${t("drop.done")}\n${t("done.title", { title: item.title })}`, {
    parse_mode: "HTML",
    reply_markup: nextKeyboard(),
  });
  await ctx.answerCallbackQuery();
});

const expiresAt = (ctx: BotContext) =>
  new Date(clock(ctx).getTime() + PENDING_MINUTES * 60_000).toISOString();

now.callbackQuery(nowPattern.tooBig, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  await ctx.answerCallbackQuery();
  const { ai, db, logger } = ctx.deps;

  let suggested: string[] | undefined;
  if (ai && ctx.user.aiEnabled) {
    try {
      await ctx.replyWithChatAction("typing");
      const result = await ai.split(
        { title: item.title, firstStep: item.firstStep },
        AbortSignal.timeout(20_000),
      );
      suggested = result.steps
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 7);
    } catch (err) {
      logger.warn({ err, itemId: item.id }, "AI split failed, asking the user instead");
    }
  }

  await setPendingAction(db, ctx.user.id, {
    kind: "split",
    itemId: item.id,
    expiresAt: expiresAt(ctx),
    ...(suggested?.length && { suggested }),
  });
  if (!suggested?.length) {
    await ctx.editMessageText(t("split.ask", { title: item.title }), { parse_mode: "HTML" });
    return;
  }
  const steps = suggested.map((s, i) => `${i + 1}. ${s}`).join("\n");
  await ctx.editMessageText(t("split.suggested", { title: item.title, steps }), {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard()
      .text(t("btn.useSteps"), nowCb.useSteps(item.id))
      .text(t("btn.ownSteps"), nowCb.ownSteps(item.id)),
  });
});

now.callbackQuery(nowPattern.useSteps, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  const action = ctx.user.pendingAction;
  const steps =
    action?.kind === "split" && action.itemId === item.id ? action.suggested : undefined;
  if (!steps?.length) return ctx.answerCallbackQuery({ text: t("error.itemGone") });
  await setPendingAction(ctx.deps.db, ctx.user.id, null);
  const [first] = await splitItem(ctx.deps.db, ctx.user.id, item.id, steps);
  const view = await renderTask(ctx, first!, []);
  await ctx.editMessageText(`${t("split.done", { count: steps.length })}\n\n${view.text}`, {
    parse_mode: "HTML",
    reply_markup: view.reply_markup,
  });
  await ctx.answerCallbackQuery();
});

now.callbackQuery(nowPattern.ownSteps, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  await ctx.editMessageText(t("split.ask", { title: item.title }), { parse_mode: "HTML" });
  await ctx.answerCallbackQuery();
});

now.callbackQuery(nowPattern.firstStep, async (ctx) => {
  const item = await itemFromMatch(ctx);
  if (!item) return;
  await setPendingAction(ctx.deps.db, ctx.user.id, {
    kind: "firstStep",
    itemId: item.id,
    expiresAt: expiresAt(ctx),
  });
  await ctx.editMessageText(t("firstStep.ask", { title: item.title }), { parse_mode: "HTML" });
  await ctx.answerCallbackQuery();
});
