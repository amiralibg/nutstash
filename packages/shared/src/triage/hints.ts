import * as chrono from "chrono-node";
import { localDate, tzOffsetMinutes, zonedTime } from "./time.js";

export type Energy = "low" | "med" | "high";
export type DueKind = "soft" | "deadline";

export type Hints = {
  /** Text with every recognised hint removed. */
  title: string;
  /** `#work` → "work". The caller matches it against area names. */
  areaTags: string[];
  /** `+billing` → "billing". */
  projectTags: string[];
  estimateMin?: number;
  energy?: Energy;
  dueAt?: Date;
  dueKind?: DueKind;
};

const AREA_TAG = /(^|\s)#([\p{L}\p{N}_-]+)/gu;
const PROJECT_TAG = /(^|\s)\+([\p{L}\p{N}_-]+)/gu;
const ESTIMATE = /(^|\s)~(?:(\d+)h)?(?:(\d+)m(?:in)?)?(?=\s|$)/giu;
const ENERGY = /(^|\s)!(low|med|medium|high)(?=\s|$)/giu;
const DUE_FLAG = /(^|\s)!due(?=\s|$)/giu;
/** Words just before a date that turn it into a deadline. */
const DEADLINE_WORDS = /\b(by|due|deadline|before|until|no later than)\s*:?\s*$/i;
/** Joining words left dangling once a date is removed from the title. */
const DANGLING =
  /\s+(by|due|deadline|before|until|on|at|in|for|from|no later than)(\s+(the|this|that))?\s*:?\s*$/i;

const tidy = (s: string) => s.replace(/\s{2,}/g, " ").trim();

function takeAll(text: string, pattern: RegExp, onMatch: (m: RegExpMatchArray) => boolean) {
  return text.replace(pattern, (...args) => {
    const match = args.slice(0, -2) as unknown as RegExpMatchArray;
    return onMatch(match) ? (match[1] ?? "") : match[0]!;
  });
}

/**
 * Pull optional capture hints out of free text:
 *   fix flaky test #work +billing ~30m !low by friday 5pm
 * Dates are read in plain words in the user's timezone. A date without a time
 * means the end of that day. "by/due/before …" or `!due` make it a deadline.
 */
export function parseHints(raw: string, options: { now: Date; timezone: string }): Hints {
  const hints: Hints = { title: "", areaTags: [], projectTags: [] };
  let text = raw;

  text = takeAll(text, AREA_TAG, (m) => (hints.areaTags.push(m[2]!.toLowerCase()), true));
  text = takeAll(text, PROJECT_TAG, (m) => (hints.projectTags.push(m[2]!.toLowerCase()), true));
  text = takeAll(text, ESTIMATE, (m) => {
    const minutes = Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
    if (minutes <= 0) return false;
    hints.estimateMin = Math.min(minutes, 24 * 60);
    return true;
  });
  text = takeAll(text, ENERGY, (m) => {
    const level = m[2]!.toLowerCase();
    hints.energy = level === "medium" ? "med" : (level as Energy);
    return true;
  });
  let deadline = false;
  text = takeAll(text, DUE_FLAG, () => ((deadline = true), true));

  const reference = {
    instant: options.now,
    timezone: tzOffsetMinutes(options.timezone, options.now),
  };
  const [found] = chrono.casual.parse(text, reference, { forwardDate: true });
  // Ignore weak matches like a bare month ("I may go") or a bare number.
  const certain = (c: "day" | "weekday" | "hour") => found?.start.isCertain(c) ?? false;
  if (found && (certain("day") || certain("weekday") || certain("hour"))) {
    const before = text.slice(0, found.index);
    const after = text.slice(found.index + found.text.length);
    if (DEADLINE_WORDS.test(before)) deadline = true;

    let dueAt = found.start.date();
    if (!certain("hour")) {
      // Date only: the end of that day in the user's timezone.
      dueAt = zonedTime(options.timezone, localDate(options.timezone, dueAt), "23:59");
    }
    hints.dueAt = dueAt;
    text = `${before.replace(DANGLING, "")} ${after}`;
  }
  if (hints.dueAt) hints.dueKind = deadline ? "deadline" : "soft";

  hints.title = tidy(text);
  return hints;
}
