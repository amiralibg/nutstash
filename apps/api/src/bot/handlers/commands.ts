import { Composer, InlineKeyboard } from "grammy";
import type { BotContext } from "../context.js";
import { t } from "../i18n/index.js";
import { askTimezone } from "./timezone.js";

export const commands = new Composer<BotContext>();

commands.command("start", async (ctx) => {
  const url = ctx.deps.publicUrl;
  await ctx.reply(t("start.welcome", { name: ctx.user.firstName }), {
    ...(url && {
      reply_markup: new InlineKeyboard().url(t("canvas.open"), `${url.replace(/\/$/, "")}/`),
    }),
  });
  if (!ctx.user.timezoneConfirmed) await askTimezone(ctx);
  else await ctx.reply(t("start.next"));
});
commands.command("help", (ctx) => ctx.reply(t("canvas.help"), { parse_mode: "HTML" }));

/** Registered with Telegram on startup so the "/" menu shows descriptions. */
export const COMMAND_MENU = [
  { command: "start", description: t("commands.start") },
  { command: "now", description: t("commands.now") },
  { command: "inbox", description: t("commands.inbox") },
  { command: "help", description: t("commands.help") },
];
