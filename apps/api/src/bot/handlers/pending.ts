import { getItem, items, setPendingAction, splitItem } from "@nutstash/db";
import { and, eq } from "drizzle-orm";
import { Composer } from "grammy";
import type { BotContext } from "../context.js";
import { t } from "../i18n/index.js";
import { renderTask } from "./now.js";

/**
 * Answers to a question the bot just asked ("what's the first step?").
 * Runs before capture; anything else falls through and is captured as usual.
 */
export const pending = new Composer<BotContext>();

pending.on("message:text", async (ctx, next) => {
  const action = ctx.user.pendingAction;
  const text = ctx.message.text.trim();
  if (!action || text.startsWith("/") || ctx.message.forward_origin) return next();
  const { db } = ctx.deps;
  const now = ctx.deps.now?.() ?? new Date();
  if (new Date(action.expiresAt) < now) {
    await setPendingAction(db, ctx.user.id, null);
    return next();
  }
  // The evening shutdown and timezone questions are handled elsewhere.
  if (action.kind === "shutdown" || action.kind === "timezone") return next();

  await setPendingAction(db, ctx.user.id, null);
  const item = await getItem(db, ctx.user.id, action.itemId);
  if (!item) return next();

  if (action.kind === "split") {
    const steps = text
      .split("\n")
      .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
      .filter(Boolean)
      .slice(0, 10);
    const [first] = await splitItem(db, ctx.user.id, item.id, steps);
    if (!first) return next();
    const view = await renderTask(ctx, first, []);
    await ctx.reply(`${t("split.done", { count: steps.length })}\n\n${view.text}`, {
      parse_mode: "HTML",
      reply_markup: view.reply_markup,
    });
    return;
  }

  const [updated] = await db
    .update(items)
    .set({ firstStep: text.slice(0, 300) })
    .where(and(eq(items.id, item.id), eq(items.userId, ctx.user.id)))
    .returning();
  const view = await renderTask(ctx, updated!, []);
  await ctx.reply(`${t("firstStep.saved")}\n\n${view.text}`, {
    parse_mode: "HTML",
    reply_markup: view.reply_markup,
  });
});
