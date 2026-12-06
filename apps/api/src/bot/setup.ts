import type { Bot } from "grammy";
import type { Logger } from "pino";
import type { BotContext } from "./context.js";
import { COMMAND_MENU } from "./handlers/commands.js";

/** Update types the bot handles. Telegram only sends what is listed here. */
export const ALLOWED_UPDATES = ["message", "callback_query"] as const;

export const webhookPath = (secret: string) => `/api/telegram/webhook/${secret}`;

type SetupOptions = {
  publicUrl: string | undefined;
  webhookSecret: string | undefined;
  logger: Logger;
};

/** Registers commands and the menu button. Runs on every start, so config changes apply. */
async function registerMenus(bot: Bot<BotContext>, _options: SetupOptions) {
  await bot.api.setMyCommands(COMMAND_MENU);
  // The Mini App is gone; the menu lists commands, and replies carry an "Open the canvas" link.
  await bot.api.setChatMenuButton({ menu_button: { type: "commands" } });
}

export async function startWebhookMode(bot: Bot<BotContext>, options: SetupOptions) {
  const { publicUrl, webhookSecret, logger } = options;
  if (!publicUrl || !webhookSecret)
    throw new Error("Webhook mode needs PUBLIC_URL and TELEGRAM_WEBHOOK_SECRET");
  await bot.init();
  await registerMenus(bot, options);
  await bot.api.setWebhook(new URL(webhookPath(webhookSecret), publicUrl).toString(), {
    secret_token: webhookSecret,
    allowed_updates: [...ALLOWED_UPDATES],
  });
  logger.info({ bot: bot.botInfo.username }, "telegram webhook registered");
}

export async function startPollingMode(bot: Bot<BotContext>, options: SetupOptions) {
  await bot.init();
  await registerMenus(bot, options);
  await bot.api.deleteWebhook();
  // Not awaited: start() resolves only when polling stops.
  void bot.start({
    allowed_updates: [...ALLOWED_UPDATES],
    onStart: (info) => options.logger.info({ bot: info.username }, "telegram long polling started"),
  });
}
