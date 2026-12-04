import { Composer } from "grammy";
import type { BotContext } from "../context.js";
import { t } from "../i18n/index.js";

export const commands = new Composer<BotContext>();

commands.command("start", (ctx) => ctx.reply(t("start.welcome", { name: ctx.user.firstName })));
commands.command("help", (ctx) => ctx.reply(t("help")));

/** Registered with Telegram on startup so the "/" menu shows descriptions. */
export const COMMAND_MENU = [
  { command: "start", description: t("commands.start") },
  { command: "now", description: t("commands.now") },
  { command: "today", description: t("commands.today") },
  { command: "plan", description: t("commands.plan") },
  { command: "help", description: t("commands.help") },
];
