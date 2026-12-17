import { parseDate } from "chrono-node";
import { localDate } from "../triage/time.js";
import { addDays, addMonths, at, HOUR, localClock, weekday } from "./day.js";

/** A repeating schedule carried by `@daily`, `@weekdays`, `@weekly` or `@monthly`. */
export type Recurrence = "daily" | "weekdays" | "weekly" | "monthly";

/** A parsed `@token` on a line. */
export interface AtTime {
  /** The token as written, including `@`. */
  readonly raw: string;
  /** Index of `@` in the line. */
  readonly index: number;
  /** Resolved instant, or null when the token couldn't be read. */
  readonly due: number | null;
  /** "fixed": one of the known forms; "chrono": read by chrono-node; "unknown": needs a pick. */
  readonly kind: "fixed" | "chrono" | "unknown";
  /** Repeating cadence, when the token repeats (`@daily`, `@weekdays`, `@weekly`, `@monthly`). */
  readonly repeat?: Recurrence | null;
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const TIME = String.raw`(\d{1,2})(?::(\d{2}))?\s?(am|pm)?`;
const DAY_WORD = String.raw`(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?)`;
const MONTH_WORD = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;

// Longest forms first. Each alternative is anchored right after "@".
const FORMS: {
  re: RegExp;
  kind: "repeat" | "weekdayTime" | "monthDay" | "time" | "word" | "weekday";
}[] = [
  {
    re: new RegExp(
      String.raw`^(?:(weekly)(?:\s+${DAY_WORD})?|(daily|weekdays|monthly))(?:\s+${TIME}(?![\w:]))?(?!\w)`,
      "i",
    ),
    kind: "repeat",
  },
  { re: new RegExp(String.raw`^${DAY_WORD}\s+${TIME}(?![\w:])`, "i"), kind: "weekdayTime" },
  {
    re: new RegExp(String.raw`^${MONTH_WORD}\s+(\d{1,2})(?!\d)(?:\s+${TIME}(?![\w:]))?`, "i"),
    kind: "monthDay",
  },
  { re: new RegExp(String.raw`^${TIME}(?![\w:])`, "i"), kind: "time" },
  { re: /^(today|tonight|tomorrow|tmr|tmrw)(?!\w)/i, kind: "word" },
  { re: new RegExp(String.raw`^${DAY_WORD}(?!\w)`, "i"), kind: "weekday" },
];

/** Default times for words that carry no clock time. */
export const DEFAULT_TIMES = { today: 17, tonight: 20, morning: 9 } as const;

function clock(
  hRaw: string,
  mRaw: string | undefined,
  ampm: string | undefined,
): { h: number; m: number } | null {
  let h = Number(hRaw);
  const m = Number(mRaw ?? 0);
  if (m > 59) return null;
  const ap = ampm?.toLowerCase();
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
  } else if (h > 23) return null;
  else if (!mRaw && h < 7) {
    // "@3" reads as 3pm: nobody schedules a 3am reminder by typing three characters.
    h += 12;
  }
  return { h, m };
}

/**
 * Finds the first `@time` token in a line and resolves it relative to `now` (the moment
 * the token was written) in `timeZone`.
 *
 * Known forms: `@3pm` `@14:30` `@today` `@tonight` `@tomorrow` `@fri` `@fri 14:30`
 * `@dec 18`. Anything else after `@` is tried with chrono-node (`@next-week` reads as
 * "next week"); if that fails too the token is `unknown` and the UI offers a picker.
 */
export function findAtTime(line: string, now: number, timeZone: string): AtTime | null {
  const re = /(^|[\s(])@(?=\S)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const index = m.index + m[1]!.length;
    const rest = line.slice(index + 1);
    const today = localDate(timeZone, new Date(now));
    for (const form of FORMS) {
      const f = form.re.exec(rest);
      if (!f) continue;
      const raw = "@" + f[0];
      let due: number;
      let repeat: Recurrence | null = null;
      if (form.kind === "repeat") {
        repeat = (f[1] ?? f[3])!.toLowerCase() as Recurrence;
        let c: { h: number; m: number } = { h: DEFAULT_TIMES.morning, m: 0 };
        if (f[4]) {
          const cc = clock(f[4], f[5], f[6]);
          if (!cc) continue;
          c = cc;
        }
        if (repeat === "daily") {
          due = at(timeZone, today, c.h, c.m);
          if (due < now - HOUR) due = at(timeZone, addDays(today, 1), c.h, c.m);
        } else if (repeat === "weekdays") {
          let date = today;
          due = at(timeZone, date, c.h, c.m);
          if (due < now - HOUR) {
            date = addDays(date, 1);
            due = at(timeZone, date, c.h, c.m);
          }
          while (weekday(date) === 0 || weekday(date) === 6) {
            date = addDays(date, 1);
            due = at(timeZone, date, c.h, c.m);
          }
        } else if (repeat === "weekly") {
          if (f[2]) {
            const target = DAYS.indexOf(f[2].toLowerCase().slice(0, 3));
            let ahead = (target - weekday(today) + 7) % 7;
            if (ahead === 0 && at(timeZone, today, c.h, c.m) < now - HOUR) ahead = 7;
            due = at(timeZone, addDays(today, ahead), c.h, c.m);
          } else {
            due = at(timeZone, today, c.h, c.m);
            if (due < now - HOUR) due = at(timeZone, addDays(today, 7), c.h, c.m);
          }
        } else {
          due = at(timeZone, today, c.h, c.m);
          if (due < now - HOUR) due = at(timeZone, addMonths(today, 1), c.h, c.m);
        }
      } else if (form.kind === "time") {
        const c = clock(f[1]!, f[2], f[3]);
        if (!c) continue;
        due = at(timeZone, today, c.h, c.m);
        // A time more than an hour ago means the next one.
        if (due < now - HOUR) due = at(timeZone, addDays(today, 1), c.h, c.m);
      } else if (form.kind === "word") {
        const w = f[1]!.toLowerCase();
        if (w === "today") due = at(timeZone, today, DEFAULT_TIMES.today);
        else if (w === "tonight") due = at(timeZone, today, DEFAULT_TIMES.tonight);
        else due = at(timeZone, addDays(today, 1), DEFAULT_TIMES.morning);
      } else if (form.kind === "weekday" || form.kind === "weekdayTime") {
        const target = DAYS.indexOf(f[1]!.toLowerCase().slice(0, 3));
        let ahead = (target - weekday(today) + 7) % 7;
        let c: { h: number; m: number } = { h: DEFAULT_TIMES.morning, m: 0 };
        if (form.kind === "weekdayTime") {
          const cc = clock(f[2]!, f[3], f[4]);
          if (!cc) continue;
          c = cc;
        }
        if (ahead === 0 && at(timeZone, today, c.h, c.m) < now) ahead = 7;
        due = at(timeZone, addDays(today, ahead), c.h, c.m);
      } else {
        const month = MONTHS.indexOf(f[1]!.toLowerCase().slice(0, 3));
        const day = Number(f[2]);
        if (day < 1 || day > 31) continue;
        let c: { h: number; m: number } = { h: DEFAULT_TIMES.morning, m: 0 };
        if (f[3]) {
          const cc = clock(f[3], f[4], f[5]);
          if (cc) c = cc;
        }
        let year = Number(today.slice(0, 4));
        const mk = (y: number) =>
          `${y}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        if (mk(year) < today) year++;
        due = at(timeZone, mk(year), c.h, c.m);
      }
      return repeat
        ? { raw, index, due, kind: "fixed", repeat }
        : { raw, index, due, kind: "fixed" };
    }
    // Not a known form: let chrono-node try the word after "@".
    const word = /^\S+/.exec(rest)?.[0] ?? "";
    const phrase = word.replace(/[-_]/g, " ").replace(/[.,;!?]+$/, "");
    const offsetMin = tzOffset(timeZone, now);
    const parsed = phrase
      ? parseDate(phrase, { instant: new Date(now), timezone: offsetMin }, { forwardDate: true })
      : null;
    const raw = "@" + word.replace(/[.,;!?]+$/, "");
    if (parsed) return { raw, index, due: parsed.getTime(), kind: "chrono" };
    return { raw, index, due: null, kind: "unknown" };
  }
  return null;
}

function tzOffset(timeZone: string, now: number): number {
  const local = localClock(timeZone, now);
  const utc = new Date(now);
  let diff = (local.h - utc.getUTCHours()) * 60 + (local.m - utc.getUTCMinutes());
  if (diff > 14 * 60) diff -= 24 * 60;
  if (diff < -12 * 60) diff += 24 * 60;
  return diff;
}

/** Removes the `@token` from a line, for labels. */
export function stripAtTime(line: string, token: AtTime | null): string {
  if (!token) return line;
  return (line.slice(0, token.index) + line.slice(token.index + token.raw.length))
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * The next occurrence of a repeating task after `now`, preserving the local clock time of
 * `baseDue` (or 9:00 if none). Always strictly in the future relative to both `baseDue` and `now`.
 */
export function nextRecurrence(
  repeat: Recurrence,
  baseDue: number | null,
  now: number,
  timeZone: string,
): number {
  const ref = baseDue ?? now;
  const c = baseDue ? localClock(timeZone, baseDue) : { h: DEFAULT_TIMES.morning, m: 0 };
  let date = localDate(timeZone, new Date(ref));
  const step = () => {
    if (repeat === "daily") date = addDays(date, 1);
    else if (repeat === "weekdays") {
      date = addDays(date, 1);
      while (weekday(date) === 0 || weekday(date) === 6) date = addDays(date, 1);
    } else if (repeat === "weekly") date = addDays(date, 7);
    else date = addMonths(date, 1);
  };
  step();
  let next = at(timeZone, date, c.h, c.m);
  while (next <= now) {
    step();
    next = at(timeZone, date, c.h, c.m);
  }
  return next;
}
