import { setPendingAction } from "@nutstash/db";
import { Composer } from "grammy";
import { sendEveningShutdown } from "../../services/rituals.js";
import { eveningPattern } from "../callbacks.js";
import type { BotContext } from "../context.js";
import { t } from "../i18n/index.js";

export const evening = new Composer<BotContext>();

evening.command("shutdown", (ctx) =>
  sendEveningShutdown(ctx.deps.db, ctx.user, ctx.deps.now?.() ?? new Date(), (text, options) =>
    ctx.reply(text, options),
  ),
);

evening.callbackQuery(eveningPattern.close, async (ctx) => {
  await setPendingAction(ctx.deps.db, ctx.user.id, null);
  await ctx.editMessageReplyMarkup();
  await ctx.answerCallbackQuery();
  await ctx.reply(t("evening.closed"));
});
