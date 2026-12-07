import type { BriefAiInput } from "@wisp/ai";
import { DAY, localClock, localDate, type AiBriefRequest } from "@wisp/shared";

/** Caps on what one brief request sends, newest blocks first. */
export const MAX_BLOCKS = 120;
export const MAX_LINES = 40;
export const MAX_LINE_CHARS = 300;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-07 15:00" in `timeZone`. */
export function localStamp(timeZone: string, t: number): string {
  const { h, m } = localClock(timeZone, t);
  return `${localDate(timeZone, new Date(t))} ${pad(h)}:${pad(m)}`;
}

/** "2026-12-07 (Monday) 09:30" in `timeZone`. */
export function localNow(timeZone: string, t: number): string {
  const date = localDate(timeZone, new Date(t));
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const day = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  const { h, m } = localClock(timeZone, t);
  return `${date} (${day}) ${pad(h)}:${pad(m)}`;
}

export interface RefTarget {
  itemId: string;
  lineId: string | null;
}

/**
 * Turns the canvas blocks into what the model sees (docs/ai-providers.md): line texts, due
 * times, postpone counts, loop names and ages, with ids swapped for short refs.
 */
export function briefSummary(
  req: Pick<AiBriefRequest, "blocks" | "memory" | "oneThing">,
  now: number,
  timeZone: string,
): { input: BriefAiInput; refs: Map<string, RefTarget> } {
  const refs = new Map<string, RefTarget>();
  const blocks: BriefAiInput["blocks"] = [];
  const sorted = [...req.blocks].sort((a, b) => b.touched - a.touched);
  for (const b of sorted) {
    if (blocks.length >= MAX_BLOCKS) break;
    const lines = b.lines.filter((l) => l.text.trim()).slice(0, MAX_LINES);
    if (!lines.length) continue;
    const ref = `b${blocks.length + 1}`;
    refs.set(ref, { itemId: b.id, lineId: null });
    blocks.push({
      ref,
      loop: b.loop,
      ageDays: Math.max(0, Math.floor((now - b.touched) / DAY)),
      lines: lines.map((l, i) => {
        const lref = `${ref}.${i + 1}`;
        refs.set(lref, { itemId: b.id, lineId: l.id });
        return {
          ref: lref,
          text: l.text.trim().slice(0, MAX_LINE_CHARS),
          due: l.due ? localStamp(timeZone, l.due) : null,
          moved: l.postpones ?? 0,
        };
      }),
    });
  }
  return {
    input: {
      now: localNow(timeZone, now),
      timezone: timeZone,
      memory: req.memory.map((m) => m.trim()).filter(Boolean),
      oneThing: req.oneThing,
      blocks,
    },
    refs,
  };
}
