import { setPendingAction, users } from "@wisp/db";
import { eq } from "drizzle-orm";
import { Composer, InlineKeyboard } from "grammy";
import type { BotContext } from "../context.js";
import { t } from "../i18n/index.js";

export const timezone = new Composer<BotContext>();

const tzCb = { set: (tz: string) => `tz:${tz}`, other: () => "tz?" } as const;
const tzPattern = { set: /^tz:([\w/+-]+)$/, other: /^tz\?$/ } as const;

const ALL_ZONES = Intl.supportedValuesOf("timeZone");
const BY_LANGUAGE: Record<string, string> = {
  fa: "Asia/Tehran",
  de: "Europe/Berlin",
  fr: "Europe/Paris",
  es: "Europe/Madrid",
  it: "Europe/Rome",
  nl: "Europe/Amsterdam",
  pt: "America/Sao_Paulo",
  ru: "Europe/Moscow",
  tr: "Europe/Istanbul",
  uk: "Europe/Kyiv",
  ar: "Asia/Dubai",
  hi: "Asia/Kolkata",
  ja: "Asia/Tokyo",
  en: "Europe/London",
};

/** A few likely zones: the instance default, the user's language, then common ones. */
export function suggestZones(defaultTz: string, language: string | undefined): string[] {
  const guess = language ? BY_LANGUAGE[language.split("-")[0]!] : undefined;
  const list = [guess, defaultTz, "Europe/London", "America/New_York", "Europe/Berlin"];
  return [...new Set(list.filter((z): z is string => Boolean(z) && z !== "UTC"))].slice(0, 4);
}

/** "tehran" → Asia/Tehran, "new york" → America/New_York, "europe/paris" → Europe/Paris. */
export function findZones(query: string): string[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, "_");
  if (!q) return [];
  const exact = ALL_ZONES.find((z) => z.toLowerCase() === q);
  if (exact) return [exact];
  const city = ALL_ZONES.filter((z) => z.toLowerCase().split("/").at(-1) === q);
  if (city.length > 0) return city;
  return ALL_ZONES.filter((z) => z.toLowerCase().includes(q)).slice(0, 6);
}

export function timezoneKeyboard(zones: string[], withOther = true) {
  const kb = new InlineKeyboard();
  zones.forEach((z, i) => {
    kb.text(z.replace(/_/g, " "), tzCb.set(z));
    if (i % 2 === 1) kb.row();
  });
  if (withOther) kb.row().text(t("tz.other"), tzCb.other());
  return kb;
}

export async function askTimezone(ctx: BotContext) {
  const zones = suggestZones(ctx.deps.defaultTimezone, ctx.from?.language_code);
  await ctx.reply(t("tz.ask"), { reply_markup: timezoneKeyboard(zones) });
}

timezone.callbackQuery(tzPattern.set, async (ctx) => {
  const tz = ctx.match[1]!;
  if (!ALL_ZONES.includes(tz)) return ctx.answerCallbackQuery();
  const [user] = await ctx.deps.db
    .update(users)
    .set({ timezone: tz, timezoneConfirmed: true, pendingAction: null })
    .where(eq(users.id, ctx.user.id))
    .returning();
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeStyle: "short" }).format(
    ctx.deps.now?.() ?? new Date(),
  );
  await ctx.editMessageText(
    t("tz.saved", {
      tz: tz.replace(/_/g, " "),
      time,
      morning: user!.morningAt.slice(0, 5),
      evening: user!.eveningAt.slice(0, 5),
    }),
  );
  await ctx.answerCallbackQuery();
});

timezone.callbackQuery(tzPattern.other, async (ctx) => {
  const now = ctx.deps.now?.() ?? new Date();
  await setPendingAction(ctx.deps.db, ctx.user.id, {
    kind: "timezone",
    expiresAt: new Date(now.getTime() + 10 * 60_000).toISOString(),
  });
  await ctx.editMessageText(t("tz.askOther"), { parse_mode: "HTML" });
  await ctx.answerCallbackQuery();
});

// The typed answer to "which city?"
timezone.on("message:text", async (ctx, next) => {
  const action = ctx.user.pendingAction;
  const now = ctx.deps.now?.() ?? new Date();
  if (action?.kind !== "timezone" || new Date(action.expiresAt) < now) return next();
  if (ctx.message.text.startsWith("/")) return next();
  const zones = findZones(ctx.message.text);
  if (zones.length === 0) return ctx.reply(t("tz.notFound"), { parse_mode: "HTML" });
  await ctx.reply(t("tz.pick"), { reply_markup: timezoneKeyboard(zones, false) });
});
