import { ensureUser } from "@wisp/db";
import { Bot, type BotConfig } from "grammy";
import type { BotContext, BotDeps } from "./context.js";
import { canvasBot } from "./canvas.js";
import { capture } from "./handlers/capture.js";
import { commands } from "./handlers/commands.js";
import { evening } from "./handlers/evening.js";
import { now } from "./handlers/now.js";
import { timezone } from "./handlers/timezone.js";
import { pending } from "./handlers/pending.js";
import { todayHandlers } from "./handlers/today.js";
import { t } from "./i18n/index.js";

export function createBot(token: string, deps: BotDeps, config?: BotConfig<BotContext>) {
  const bot = new Bot<BotContext>(token, config);
  const allowed = new Set(deps.allowedTelegramIds);

  // Wisp is a personal assistant: private chats only.
  bot
    .chatType("private")
    .use(async (ctx, next) => {
      ctx.deps = deps;
      if (!allowed.has(ctx.from.id)) {
        deps.logger.warn(
          { telegramId: ctx.from.id },
          "ignored message from a user not in ALLOWED_TELEGRAM_IDS",
        );
        if (ctx.message) await ctx.reply(t("notAllowed"));
        return;
      }
      const { user } = await ensureUser(
        deps.db,
        { telegramId: ctx.from.id, firstName: ctx.from.first_name },
        deps.defaultTimezone,
      );
      ctx.user = user;
      await next();
    })
    .use(canvasBot)
    .use(commands)
    .use(timezone)
    .use(now)
    .use(todayHandlers)
    .use(evening)
    .use(pending)
    .use(capture);

  bot.catch(async (err) => {
    deps.logger.error({ err: err.error, update: err.ctx.update.update_id }, "bot handler failed");
    try {
      if (err.ctx.callbackQuery) await err.ctx.answerCallbackQuery({ text: t("error.generic") });
      else if (err.ctx.chat) await err.ctx.reply(t("error.generic"));
    } catch {
      // Telegram unreachable; the log above is all we can do.
    }
  });

  return bot;
}
