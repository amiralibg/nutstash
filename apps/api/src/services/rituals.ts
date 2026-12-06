import { items, ritualLogs, setPendingAction, users, type Db } from "@wisp/db";
import { localDate, zonedTime } from "@wisp/shared";
import { and, eq, gte, inArray } from "drizzle-orm";
import { InlineKeyboard, type Api } from "grammy";
import type { Logger } from "pino";
import { eveningCb } from "../bot/callbacks.js";
import { t, tPlain } from "../bot/i18n/index.js";
import { planKeyboard, planText } from "../bot/views/plan.js";
import { planDay } from "./plan.js";

type User = typeof users.$inferSelect;
export type Ritual = "morning" | "evening";
type Send = (text: string, options: Parameters<Api["sendMessage"]>[2]) => Promise<unknown>;

/** How long after the scheduled time a ritual may still go out (e.g. after a restart). */
const WINDOW_MINUTES: Record<Ritual, number> = { morning: 180, evening: 120 };
const EVENING_CAPTURE_MINUTES = 30;

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function localMinutes(timezone: string, now: Date): number {
  const hhmm = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  return minutesOf(hhmm);
}

/** Quiet hours may wrap midnight (23:00–08:00). */
export function isQuiet(user: Pick<User, "quietStart" | "quietEnd">, minutes: number): boolean {
  const start = minutesOf(user.quietStart);
  const end = minutesOf(user.quietEnd);
  if (start === end) return false;
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/** Which ritual, if any, is due for this user right now. */
export function dueRitual(user: User, now: Date): Ritual | undefined {
  const minutes = localMinutes(user.timezone, now);
  if (isQuiet(user, minutes)) return undefined;
  for (const kind of ["morning", "evening"] as const) {
    const at = minutesOf(kind === "morning" ? user.morningAt : user.eveningAt);
    const since = minutes - at;
    if (since >= 0 && since < WINDOW_MINUTES[kind]) return kind;
  }
  return undefined;
}

/** Records the ritual for today. Returns false if it already happened. */
async function claim(db: Db, userId: number, kind: Ritual, date: string) {
  const rows = await db
    .insert(ritualLogs)
    .values({ userId, kind, date })
    .onConflictDoNothing()
    .returning({ id: ritualLogs.id });
  return rows.length > 0;
}

async function unclaim(db: Db, userId: number, kind: Ritual, date: string) {
  await db
    .delete(ritualLogs)
    .where(
      and(eq(ritualLogs.userId, userId), eq(ritualLogs.kind, kind), eq(ritualLogs.date, date)),
    );
}

/** "Here are your 3 things." Ignoring it is fine: the picks already are today's plan. */
export async function sendMorningBrief(db: Db, user: User, now: Date, send: Send) {
  const picks = await planDay(db, user, now);
  if (picks.length === 0) return; // nothing to plan: stay quiet
  await send(
    planText(picks, { mode: "morning", name: user.firstName, timezone: user.timezone, now }),
    { parse_mode: "HTML", reply_markup: planKeyboard(picks, "morning") },
  );
}

/** Celebrate what got done, then hold whatever is still in the user's head. */
export async function sendEveningShutdown(db: Db, user: User, now: Date, send: Send) {
  const midnight = zonedTime(user.timezone, localDate(user.timezone, now), "00:00");
  const done = await db
    .select({ title: items.title })
    .from(items)
    .where(and(eq(items.userId, user.id), eq(items.status, "done"), gte(items.doneAt, midnight)))
    .limit(12);

  const parts = [];
  if (done.length > 0) {
    // Each line is escaped by t(); the wrapper takes them as-is.
    const list = done.map((d) => t("plan.lineDone", { title: d.title })).join("\n");
    parts.push(tPlain("evening.wins", { list }));
  }
  parts.push(t("evening.ask"));
  await setPendingAction(db, user.id, {
    kind: "shutdown",
    expiresAt: new Date(now.getTime() + EVENING_CAPTURE_MINUTES * 60_000).toISOString(),
  });
  await send(parts.join("\n\n"), {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard().text(t("btn.shutdown"), eveningCb.close()),
  });
}

export type RitualDeps = {
  db: Db;
  logger: Logger;
  telegram: Pick<Api, "sendMessage">;
  now?: () => Date;
  /** Limit the tick to these users (tests share one database). */
  onlyUserIds?: number[];
};

/** Runs every minute in the worker. Each ritual goes out at most once per local day. */
export async function runRitualsTick(deps: RitualDeps) {
  const now = deps.now?.() ?? new Date();
  const all = await deps.db
    .select()
    .from(users)
    .where(deps.onlyUserIds ? inArray(users.id, deps.onlyUserIds) : undefined);
  for (const user of all) {
    const kind = dueRitual(user, now);
    if (!kind || user.telegramId === null) continue;
    const chatId = user.telegramId;
    const date = localDate(user.timezone, now);
    if (!(await claim(deps.db, user.id, kind, date))) continue;
    const send: Send = (text, options) => deps.telegram.sendMessage(chatId, text, options);
    try {
      await (kind === "morning"
        ? sendMorningBrief(deps.db, user, now, send)
        : sendEveningShutdown(deps.db, user, now, send));
      deps.logger.info({ userId: user.id, kind }, "ritual sent");
    } catch (err) {
      // Let the next tick try again.
      await unclaim(deps.db, user.id, kind, date);
      deps.logger.error({ err, userId: user.id, kind }, "ritual failed");
    }
  }
}
