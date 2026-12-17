import { findAtTime, nextRecurrence, stripAtTime, type AtTime } from "./at-time.js";

/** How a line reads. */
export type LineKind = "heading" | "task" | "step" | "text";

/** One line of a text block as stored in the canvas document. */
export interface LineRecord {
  /** Stable id: survives edits, moves within the block and toggling. */
  readonly id: string;
  /** Raw text as typed, e.g. `[ ] send invoice @3pm`. */
  readonly text: string;
  readonly created: number;
  /** Last time this line was edited, ticked or kept. */
  readonly touched: number;
  /** Resolved `@time`, fixed when the token was written. */
  readonly due?: number | null;
  /** Hidden from "Now" until then (+1h). */
  readonly snoozeUntil?: number | null;
  /** Postponements: +1h, Keep, editing `@time` later. Drags don't count. */
  readonly postpones?: number;
  readonly doneAt?: number | null;
  /** Carried over from v0.1 (energy, estimate, tags). */
  readonly legacy?: Readonly<{ energy?: string; estimateMin?: number; tags?: readonly string[] }>;
}

/** A line read for display and rules. */
export interface ParsedLine {
  readonly kind: LineKind;
  readonly done: boolean;
  /** Leading spaces, in steps of two. */
  readonly indent: number;
  /** Text without the task box, heading mark or arrow. */
  readonly body: string;
}

const TASK = /^(\s*)\[( |x|X)?\]\s?(.*)$/;
const HEADING = /^#\s+(.*)$/;
const STEP = /^(\s*)→\s?(.*)$/;
const REMEMBER = /^\s*remember:?\s+(.+)$/i;

/** Reads one line. `[ ]` works at the start of right-to-left lines too. */
export function parseLine(text: string): ParsedLine {
  let m = TASK.exec(text);
  if (m)
    return {
      kind: "task",
      done: /x/i.test(m[2] ?? ""),
      indent: Math.floor(m[1]!.length / 2),
      body: m[3]!,
    };
  m = HEADING.exec(text);
  if (m) return { kind: "heading", done: false, indent: 0, body: m[1]! };
  m = STEP.exec(text);
  if (m) return { kind: "step", done: false, indent: Math.floor(m[1]!.length / 2), body: m[2]! };
  const indent = /^\s*/.exec(text)![0].length;
  return { kind: "text", done: false, indent: Math.floor(indent / 2), body: text.trimStart() };
}

/** The `remember:` fact on a line, if it is one (also after a `[ ]` the list carried over). */
export function rememberOf(text: string): string | null {
  return REMEMBER.exec(parseLine(text).body)?.[1]?.trim() ?? null;
}

/** Flips a task line's box, keeping everything else. */
export function toggleTaskText(text: string): string {
  return text.replace(
    /^(\s*)\[( |x|X)?\]/,
    (_all, sp: string, mark?: string) => `${sp}[${mark && /x/i.test(mark) ? " " : "x"}]`,
  );
}

/** Line text without the task box, heading mark or `@time`, for labels and search. */
export function lineLabel(text: string, at?: AtTime | null): string {
  const body = parseLine(text).body;
  return stripAtTime(body, at === undefined ? findAtTime(body, 0, "UTC") : at).trim();
}

export interface ReconcileOptions {
  now: number;
  timeZone: string;
  newId: () => string;
}

/** Longest common subsequence of two string arrays, as index pairs. */
function lcs(a: readonly string[], b: readonly string[]): [number, number][] {
  const n = a.length,
    m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: [number, number][] = [];
  let i = 0,
    j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Dice similarity of two lines' bodies, 0 to 1. */
export function lineSimilarity(a: string, b: string): number {
  const x = parseLine(a).body.toLowerCase().trim(),
    y = parseLine(b).body.toLowerCase().trim();
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const bx = bigrams(x),
    by = bigrams(y);
  let both = 0;
  for (const [g, n] of bx) both += Math.min(n, by.get(g) ?? 0);
  return (2 * both) / (x.length - 1 + (y.length - 1));
}

const MIN_SIMILARITY = 0.35;

/**
 * Order-preserving alignment of old and new lines in one gap, maximising similarity.
 * When the gap is a one-for-one replacement, same-position lines pair even if rewritten.
 * Returns, for each new line, the index of its old line or undefined.
 */
function alignGap(
  oldLines: readonly string[],
  newLines: readonly string[],
): (number | undefined)[] {
  const n = oldLines.length,
    m = newLines.length;
  const res: (number | undefined)[] = new Array(m).fill(undefined);
  if (!n || !m) return res;
  const oneForOne = n === m;
  const score = (i: number, j: number) => {
    const s = lineSimilarity(oldLines[i]!, newLines[j]!);
    if (s >= MIN_SIMILARITY) return s;
    return oneForOne && i === j ? 0.01 : -1;
  };
  // dp[i][j]: best total for old[i..] × new[j..]
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const s = score(i, j);
      dp[i]![j] = Math.max(
        dp[i + 1]![j]!,
        dp[i]![j + 1]!,
        s >= 0 ? s + dp[i + 1]![j + 1]! : -Infinity,
      );
    }
  let i = 0,
    j = 0;
  while (i < n && j < m) {
    const s = score(i, j);
    if (s >= 0 && dp[i]![j] === s + dp[i + 1]![j + 1]!) {
      res[j] = i;
      i++;
      j++;
    } else if (dp[i]![j] === dp[i + 1]![j]) i++;
    else j++;
  }
  return res;
}

const dueToken = (text: string, now: number, tz: string) => {
  const p = parseLine(text);
  return findAtTime(p.body, now, tz);
};

/** Applies the effect of a text change on one line's record. */
function editLine(prev: LineRecord, text: string, o: ReconcileOptions): LineRecord {
  if (prev.text === text) return prev;
  const before = parseLine(prev.text);
  const after = parseLine(text);
  const oldTok = dueToken(prev.text, o.now, o.timeZone);
  const newTok = dueToken(text, o.now, o.timeZone);
  let { due, postpones, doneAt, snoozeUntil } = prev;
  if ((oldTok?.raw ?? null) !== (newTok?.raw ?? null)) {
    due = newTok?.due ?? null;
    snoozeUntil = null;
    // Pushing an existing time later counts as moving it.
    if (oldTok && newTok && prev.due && newTok.due && newTok.due > prev.due && !before.done)
      postpones = (postpones ?? 0) + 1;
  }
  if (after.kind === "task" && after.done && !before.done) doneAt = o.now;
  if (!(after.kind === "task" && after.done)) doneAt = null;
  return {
    ...prev,
    text,
    touched: o.now,
    due: due ?? null,
    postpones: postpones ?? 0,
    doneAt: doneAt ?? null,
    snoozeUntil: snoozeUntil ?? null,
  };
}

function newLine(text: string, o: ReconcileOptions): LineRecord {
  const p = parseLine(text);
  const tok = findAtTime(p.body, o.now, o.timeZone);
  return {
    id: o.newId(),
    text,
    created: o.now,
    touched: o.now,
    due: tok?.due ?? null,
    postpones: 0,
    doneAt: p.kind === "task" && p.done ? o.now : null,
    snoozeUntil: null,
  };
}

/**
 * Turns edited block text back into line records, keeping each line's id and history.
 * Unchanged lines are matched first (longest common subsequence), then changed lines are
 * paired up by position within each gap, so editing or ticking a line keeps its id.
 */
export function reconcileLines(
  prev: readonly LineRecord[],
  text: string,
  o: ReconcileOptions,
): LineRecord[] {
  const next = text.split("\n");
  const pairs = lcs(
    prev.map((l) => l.text),
    next,
  );
  const out: LineRecord[] = new Array(next.length);
  let pi = 0,
    ni = 0;
  for (const [a, b] of [...pairs, [prev.length, next.length] as [number, number]]) {
    // Inside each gap, pair changed lines with the most similar old ones, in order.
    const match = alignGap(
      prev.slice(pi, a).map((l) => l.text),
      next.slice(ni, b),
    );
    for (let k = 0; k < b - ni; k++) {
      const j = match[k];
      out[ni + k] =
        j === undefined ? newLine(next[ni + k]!, o) : editLine(prev[pi + j]!, next[ni + k]!, o);
    }
    if (a < prev.length) out[b] = prev[a]!;
    pi = a + 1;
    ni = b + 1;
  }
  return out;
}

/** Fresh line records for new text (a capture, a paste, a new block). */
export function linesFromText(text: string, o: ReconcileOptions): LineRecord[] {
  return reconcileLines([], text, o);
}

/** The block's text, one record per line. */
export function blockText(lines: readonly LineRecord[]): string {
  return lines.map((l) => l.text).join("\n");
}

/** Splits `remember:` lines out of new text. Returns the remaining text and the facts. */
export function extractRemember(text: string): { text: string; facts: string[] } {
  const facts: string[] = [];
  const keep: string[] = [];
  for (const line of text.split("\n")) {
    const fact = rememberOf(line);
    if (fact) facts.push(fact);
    else keep.push(line);
  }
  return { text: keep.join("\n"), facts };
}

/**
 * If a task line carries a repeating `@daily`/`@weekdays`/`@weekly`/`@monthly` token,
 * completing it logs `doneAt: now` and rolls `due` forward to the next occurrence while
 * keeping the task unchecked. Returns null for ordinary one-off tasks.
 */
export function completeRecurringLine(
  line: LineRecord,
  now: number,
  timeZone: string,
): LineRecord | null {
  const p = parseLine(line.text);
  if (p.kind !== "task" || p.done) return null;
  const tok = findAtTime(p.body, line.created, timeZone);
  if (!tok?.repeat) return null;
  return {
    ...line,
    touched: now,
    doneAt: now,
    due: nextRecurrence(tok.repeat, line.due ?? tok.due, now, timeZone),
    snoozeUntil: null,
    postpones: 0,
  };
}
