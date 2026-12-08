import { localClock } from "@wisp/shared";

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

/**
 * Whether `at` falls in the user's quiet hours, e.g. 23:00–08:00 (across midnight) or
 * 13:00–14:00. Start and end are "HH:MM" or "HH:MM:SS" local times; equal means none.
 */
export function inQuietHours(timeZone: string, at: number, start: string, end: string): boolean {
  const s = minutes(start);
  const e = minutes(end);
  if (s === e) return false;
  const { h, m } = localClock(timeZone, at);
  const now = h * 60 + m;
  return s < e ? now >= s && now < e : now >= s || now < e;
}
