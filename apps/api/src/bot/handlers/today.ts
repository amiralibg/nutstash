import { getItem, setDayEnergy } from "@nutstash/db";
import { Composer } from "grammy";
import { today } from "../../services/now.js";
import { loadToday, planDay, swapPick } from "../../services/plan.js";
import { planPattern } from "../callbacks.js";
import type { BotContext } from "../context.js";
import { t } from "../i18n/index.js";
import { planKeyboard, planText, type PlanMode } from "../views/plan.js";
import { renderTask, showNext } from "./now.js";

export const todayHandlers = new Composer<BotContext>();

const clock = (ctx: BotContext) => ctx.deps.now?.() ?? new Date();

function render(ctx: BotContext, picks: Awaited<ReturnType<typeof planDay>>, mode: PlanMode) {
  return {
    text: planText(picks, {
      mode,
      name: ctx.user.firstName,
      timezone: ctx.user.timezone,
      now: clock(ctx),
    }),
    options: { parse_mode: "HTML" as const, reply_markup: planKeyboard(picks, mode) },
  };
}

/** Keep the morning greeting when a morning brief is edited. */
const planModeOf = (ctx: BotContext): PlanMode =>
  ctx.callbackQuery?.message?.text?.startsWith("☀️") ? "morning" : "plan";

todayHandlers.command("today", async (ctx) => {
  let { picks } = await loadToday(ctx.deps.db, ctx.user, clock(ctx));
  if (picks.length === 0) picks = await planDay(ctx.deps.db, ctx.user, clock(ctx));
  const view = render(ctx, picks, "today");
  await ctx.reply(view.text, view.options);
});

todayHandlers.command("plan", async (ctx) => {
  const picks = await planDay(ctx.deps.db, ctx.user, clock(ctx));
  const view = render(ctx, picks, "plan");
  await ctx.reply(view.text, view.options);
});

todayHandlers.callbackQuery(planPattern.replan, async (ctx) => {
  const picks = await planDay(ctx.deps.db, ctx.user, clock(ctx));
  const view = render(ctx, picks, "plan");
  await ctx.editMessageText(view.text, view.options);
  await ctx.answerCallbackQuery();
});

todayHandlers.callbackQuery(planPattern.swap, async (ctx) => {
  const picks = await swapPick(ctx.deps.db, ctx.user, clock(ctx), Number(ctx.match[1]));
  const view = render(ctx, picks, planModeOf(ctx));
  await ctx.editMessageText(view.text, view.options);
  await ctx.answerCallbackQuery();
});

todayHandlers.callbackQuery(planPattern.energy, async (ctx) => {
  const level = ctx.match[1] as "low" | "med" | "high";
  await setDayEnergy(ctx.deps.db, ctx.user.id, today(ctx.user, clock(ctx)), level);
  // Energy changes what fits, so pick again (done picks stay).
  const picks = await planDay(ctx.deps.db, ctx.user, clock(ctx));
  const view = render(ctx, picks, planModeOf(ctx));
  await ctx.editMessageText(view.text, view.options);
  await ctx.answerCallbackQuery({ text: t("now.energySet", { energy: level }) });
});

todayHandlers.callbackQuery(planPattern.go, async (ctx) => {
  const { picks } = await loadToday(ctx.deps.db, ctx.user, clock(ctx));
  const view = render(ctx, picks, "today");
  await ctx.editMessageText(view.text, view.options);
  await ctx.answerCallbackQuery();
  await showNext(ctx, "reply");
});

todayHandlers.callbackQuery(planPattern.open, async (ctx) => {
  const item = await getItem(ctx.deps.db, ctx.user.id, Number(ctx.match[1]));
  if (!item) return ctx.answerCallbackQuery({ text: t("error.itemGone") });
  const view = await renderTask(ctx, item, ["planned"]);
  await ctx.reply(view.text, { parse_mode: "HTML", reply_markup: view.reply_markup });
  await ctx.answerCallbackQuery();
});
