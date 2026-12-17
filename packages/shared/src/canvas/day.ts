import { localDate, zonedTime } from "../triage/time.js";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Hour at which a new "day" starts for the one thing and the brief. */
export const DAY_START_HOUR = 4;

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Adds months to a YYYY-MM-DD date, clamping to the target month's last day. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, for a YYYY-MM-DD date. */
export function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** The wall-clock hour and minute of an instant in a timezone. */
export function localClock(timeZone: string, at: number): { h: number; m: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(at));
  return {
    h: Number(parts.find((p) => p.type === "hour")?.value ?? 0),
    m: Number(parts.find((p) => p.type === "minute")?.value ?? 0),
  };
}

/** The instant of `HH:MM` on a local date. */
export function at(timeZone: string, date: string, h: number, m = 0): number {
  return zonedTime(
    timeZone,
    date,
    `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
  ).getTime();
}

/** The "day" an instant belongs to, where days start at 4am local. */
export function dayKey(timeZone: string, t: number): string {
  const date = localDate(timeZone, new Date(t));
  return localClock(timeZone, t).h < DAY_START_HOUR ? addDays(date, -1) : date;
}

/** True when two instants fall on the same 4am-to-4am day. */
export function sameDay(timeZone: string, a: number, b: number): boolean {
  return dayKey(timeZone, a) === dayKey(timeZone, b);
}
