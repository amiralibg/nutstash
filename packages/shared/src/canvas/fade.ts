import { DAY } from "./day.js";
import { parseLine, type LineRecord } from "./lines.js";

/** Untouched for this long, things start to fade… */
export const FADE_START = 2 * DAY;
/** …and are fully faded at this age. */
export const FADE_FULL = 7 * DAY;

/** 0 (fresh) to 1 (fully faded) for something last touched at `touched`. */
export function fadeAmount(touched: number, now: number): number {
  return Math.max(0, Math.min(1, (now - touched - FADE_START) / (FADE_FULL - FADE_START)));
}

/** A block's latest touch: its own (moves, Keep) or any of its lines'. */
export function blockTouched(lines: readonly LineRecord[], ownTouched = 0): number {
  let t = ownTouched;
  for (const l of lines) if (l.touched > t) t = l.touched;
  return t;
}

/** True for an open task line. */
export function isOpenTask(line: LineRecord): boolean {
  const p = parseLine(line.text);
  return p.kind === "task" && !p.done;
}

/**
 * How stale one open task line is (0 to 1). A stale line inside a fresh block loses
 * contrast on its own and shows up in "Going quiet".
 */
export function lineStaleness(line: LineRecord, now: number): number {
  return isOpenTask(line) ? fadeAmount(line.touched, now) : 0;
}

/** Visual for a fade amount: opacity only (no blur), plus a slight sink. */
export function fadeStyle(k: number): { opacity: number; transform: string } {
  return {
    opacity: 1 - 0.72 * k,
    transform: k ? `translateY(${(k * 14).toFixed(1)}px) rotate(${(-k * 2).toFixed(2)}deg)` : "",
  };
}
