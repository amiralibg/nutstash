import { DAY, HOUR, localClock, MINUTE, sameDay } from "./day.js";
import { fadeAmount } from "./fade.js";
import { findAtTime, stripAtTime } from "./at-time.js";
import { parseLine, type LineRecord } from "./lines.js";

/** A text block as the brief sees it. */
export interface BriefBlock {
  id: string;
  lines: readonly LineRecord[];
  /** Latest touch of the block (its own or any line's). */
  touched: number;
  /** Name of the loop it sits in, if any. */
  loop: string | null;
}

export interface BriefTimer {
  id: string;
  label: string;
  end: number | null;
}

export interface BriefInput {
  now: number;
  timeZone: string;
  blocks: readonly BriefBlock[];
  timers: readonly BriefTimer[];
  memory: readonly string[];
  /** Today's one thing, if any. */
  oneThing: { itemId: string; lineId?: string | null; label: string } | null;
  /** When the owner was last here before this visit. */
  lastVisit: number | null;
  /** When this visit started. */
  sessionStart: number;
  /** How many things changed since the last visit. */
  changedSince: number;
}

/** One row in a brief section. */
export interface BriefRow {
  itemId: string;
  lineId: string | null;
  label: string;
  loop: string | null;
  /** Due time for Now and Later rows. */
  due?: number;
  isTask?: boolean;
  /** Postponements so far ("Moved N times"). */
  moved?: number;
  /** How long it has been untouched, for Going quiet. */
  quietFor?: number;
}

export interface Brief {
  greeting: string;
  /** "Last here 2 days ago · 3 things changed since". */
  sub: string;
  /** Short lines from memory rules and the clock. */
  says: string[];
  oneThing: { itemId: string; lineId?: string | null; label: string } | null;
  now: BriefRow[];
  later: BriefRow[];
  /** Open lines due between 12 hours and 7 days from now. */
  upcoming: BriefRow[];
  /** Open tasks and notes waiting in the Inbox loop (not already in Now). */
  inbox: BriefRow[];
  quiet: BriefRow[];
  /** Tasks finished today (4am to 4am, including rolled recurring tasks). */
  doneToday: number;
  /** Checked `[x]` tasks still sitting on the canvas. */
  doneCount: number;
  calm: boolean;
}

/** Due this long ago still counts as "now"; older dues go quiet instead of nagging. */
export const NOW_WINDOW = 3 * DAY;
export const LATER_WINDOW = 12 * HOUR;
/** Upcoming covers the next 7 days beyond Later today. */
export const UPCOMING_WINDOW = 7 * DAY;
/** A block with open tasks shows in Going quiet once it has faded this much. */
export const QUIET_FADE = 0.2;

export function greeting(hour: number): string {
  if (hour < 5) return "still up?";
  if (hour < 12) return "morning.";
  if (hour < 17) return "afternoon.";
  if (hour < 22) return "evening.";
  return "late one.";
}

/** "3 min", "5h", "2 days". */
export function ago(ms: number): string {
  const v = Math.max(0, ms);
  const d = Math.floor(v / DAY);
  if (d >= 1) return d === 1 ? "1 day" : `${d} days`;
  const h = Math.floor(v / HOUR);
  if (h >= 1) return `${h}h`;
  return `${Math.max(1, Math.floor(v / MINUTE))} min`;
}

const label = (line: LineRecord): string => {
  const body = parseLine(line.text).body;
  return stripAtTime(body, findAtTime(body, line.created, "UTC")).trim();
};

const memHas = (memory: readonly string[], re: RegExp) => memory.some((m) => re.test(m));

/** Whether an open line is due now, later today, or in the coming week. */
function dueState(line: LineRecord, now: number): "now" | "later" | "upcoming" | null {
  const p = parseLine(line.text);
  if (!line.due || (p.kind === "task" && p.done)) return null;
  if (line.snoozeUntil && line.snoozeUntil > now) return null;
  if (line.due <= now) return now - line.due < NOW_WINDOW ? "now" : null;
  if (line.due - now < LATER_WINDOW) return "later";
  return line.due - now <= UPCOMING_WINDOW ? "upcoming" : null;
}

/** The rule-based brief: only what needs showing. Works fully without AI. */
export function buildBrief(input: BriefInput): Brief {
  const { now, blocks } = input;
  const hour = localClock(input.timeZone, now).h;
  const nowRows: BriefRow[] = [];
  const later: BriefRow[] = [];
  const upcoming: BriefRow[] = [];
  const inbox: BriefRow[] = [];
  const quiet: BriefRow[] = [];
  let doneToday = 0;
  let doneCount = 0;
  for (const b of blocks) {
    let hasOpen = false;
    const inInbox = b.loop?.trim().toLowerCase() === "inbox";
    let inboxAdded = false;
    for (const l of b.lines) {
      const p = parseLine(l.text);
      if (p.kind === "task" && p.done) doneCount++;
      if (l.doneAt && sameDay(input.timeZone, l.doneAt, now)) doneToday++;
      if (p.kind === "task" && !p.done) hasOpen = true;
      const s = dueState(l, now);
      if (s) {
        const row: BriefRow = {
          itemId: b.id,
          lineId: l.id,
          label: label(l),
          loop: b.loop,
          due: l.due ?? 0,
          isTask: p.kind === "task",
          moved: l.postpones ?? 0,
        };
        if (s === "now") nowRows.push(row);
        else if (s === "later") later.push(row);
        else upcoming.push(row);
      }
      if (inInbox && p.kind === "task" && !p.done && s !== "now") {
        const text = label(l);
        if (text) {
          inbox.push({
            itemId: b.id,
            lineId: l.id,
            label: text,
            loop: b.loop,
            ...(l.due ? { due: l.due } : {}),
            isTask: true,
          });
          inboxAdded = true;
        }
      }
    }
    if (inInbox && !inboxAdded && !hasOpen) {
      const note = b.lines.find((l) => {
        const p = parseLine(l.text);
        return p.kind === "text" && p.body.trim().length > 0;
      });
      if (note && dueState(note, now) !== "now") {
        inbox.push({
          itemId: b.id,
          lineId: note.id,
          label: label(note),
          loop: b.loop,
          ...(note.due ? { due: note.due } : {}),
          isTask: false,
        });
      }
    }
    if (hasOpen && fadeAmount(b.touched, now) > QUIET_FADE && b.id !== input.oneThing?.itemId) {
      const first = b.lines.find((l) => {
        const p = parseLine(l.text);
        return p.kind === "task" && !p.done;
      });
      quiet.push({
        itemId: b.id,
        lineId: null,
        label: first ? label(first) : "",
        loop: b.loop,
        quietFor: now - b.touched,
      });
    }
  }
  nowRows.sort((a, c) => (a.due ?? 0) - (c.due ?? 0));
  later.sort((a, c) => (a.due ?? 0) - (c.due ?? 0));
  upcoming.sort((a, c) => (a.due ?? 0) - (c.due ?? 0));
  quiet.sort((a, c) => (c.quietFor ?? 0) - (a.quietFor ?? 0));

  const says: string[] = [];
  const running = input.timers.find((t) => t.end && t.end > now);
  if (running?.end)
    says.push(`${running.label} running, ${Math.ceil((running.end - now) / MINUTE)} min left`);
  if (memHas(input.memory, /noon|morning|sharp|before \d/i)) {
    says.push(
      hour < 5
        ? "It's late. Write it down, sleep, deal with it tomorrow."
        : hour < 12
          ? "Your sharp hours: do the hard thing first."
          : "Past your sharp hours: small easy wins count.",
    );
  }
  const mins = Math.floor((now - input.sessionStart) / MINUTE);
  if (memHas(input.memory, /water|break/i) && mins >= 45)
    says.push(`${mins} min in. Water? Stand up?`);

  const gap = input.lastVisit ? now - input.lastVisit : 0;
  const changed = `${input.changedSince} thing${input.changedSince === 1 ? "" : "s"} changed since`;
  const sub = !input.lastVisit
    ? ""
    : gap > 6 * HOUR
      ? `Last here ${ago(gap)} ago · ${changed}`
      : changed;

  return {
    greeting: greeting(hour),
    sub,
    says,
    oneThing: input.oneThing,
    now: nowRows,
    later,
    upcoming,
    inbox,
    quiet,
    doneToday,
    doneCount,
    calm: !nowRows.length && !quiet.length,
  };
}

/** A note shown beside a block on the canvas. */
export type BlockNote =
  | { kind: "due"; lineId: string; isTask: boolean }
  | { kind: "soon"; lineId: string; inMs: number }
  | { kind: "quiet"; quietFor: number };

/** What the canvas says in the margin next to one block. */
export function notesFor(
  block: BriefBlock,
  now: number,
  opts: { isOneThing: boolean },
): BlockNote[] {
  const out: BlockNote[] = [];
  let soon: BlockNote | null = null;
  let due: BlockNote | null = null;
  for (const l of block.lines) {
    const s = dueState(l, now);
    if (s === "now" && !due)
      due = { kind: "due", lineId: l.id, isTask: parseLine(l.text).kind === "task" };
    else if (s === "later" && !soon && l.due && l.due - now < 4 * HOUR)
      soon = { kind: "soon", lineId: l.id, inMs: l.due - now };
  }
  if (due) out.push(due);
  else if (soon) out.push(soon);
  const open = block.lines.some((l) => {
    const p = parseLine(l.text);
    return p.kind === "task" && !p.done;
  });
  if (open && !opts.isOneThing && fadeAmount(block.touched, now) > QUIET_FADE)
    out.push({ kind: "quiet", quietFor: now - block.touched });
  return out;
}

/** The territory rule: a new project while memory asks to be checked about dropping one. */
export function territoryCheck(
  loops: readonly { id: string; created: number; name: string | null; asked: boolean }[],
  memory: readonly string[],
  now: number,
): { loopId: string; count: number; name: string | null } | null {
  if (loops.length < 3 || !memHas(memory, /new project|dropping|putting down/i)) return null;
  const newest = [...loops].sort((a, b) => b.created - a.created)[0]!;
  if (newest.asked || now - newest.created > 30 * MINUTE) return null;
  return { loopId: newest.id, count: loops.length, name: newest.name };
}
