import { subscribeClock } from "./context.js";
import type { Editor, ItemSnapshot } from "@wisp/canvas-core";
import { blockTouched, buildBrief, type Brief, type BriefBlock } from "@wisp/shared";
import { useEffect, useState } from "react";
import { now } from "./clock.js";
import type { WispDoc } from "./doc.js";
import { isLoop, loopName, loopOutline } from "./loops.js";
import type { TextData } from "./types/text.js";
import type { TimerData } from "./types/timer.js";

interface LoopInfo {
  id: string;
  name: string | null;
  outline: { x: number; y: number }[];
  area: number;
}

function inPolygon(
  p: { x: number; y: number },
  poly: readonly { x: number; y: number }[],
): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!,
      b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Text blocks in brief form, each tagged with the innermost loop it sits in. */
export function briefBlocks(editor: Editor): BriefBlock[] {
  const all = editor.store.all();
  const loops: LoopInfo[] = all
    .filter(isLoop)
    .map((l) => ({
      id: l.id,
      name: loopName(editor, l),
      outline: loopOutline(l),
      area: l.w * l.h * l.scale * l.scale,
    }));
  loops.sort((a, b) => a.area - b.area);
  const out: BriefBlock[] = [];
  for (const it of all) {
    if (it.type !== "text") continue;
    const t = it as ItemSnapshot<TextData>;
    const p = { x: t.x + 10, y: t.y + 10 };
    const loop = loops.find((l) => inPolygon(p, l.outline));
    out.push({
      id: t.id,
      lines: t.data.lines,
      touched: blockTouched(t.data.lines, Number(t.meta.touched ?? 0)),
      loop: loop?.name ?? null,
    });
  }
  return out;
}

export interface BriefContext {
  editor: Editor;
  wisp: WispDoc;
  timeZone: string;
  lastVisit: number | null;
  sessionStart: number;
}

/** Builds the brief from the canvas; refreshes on edits (throttled), memory and each minute. */
export function useBrief(ctx: BriefContext): Brief {
  const compute = () => {
    const t = now();
    const blocks = briefBlocks(ctx.editor);
    const one = ctx.wisp.todaysOneThing(ctx.timeZone, t);
    const timers = ctx.editor.store
      .all()
      .filter((i) => i.type === "timer")
      .map((i) => ({
        id: i.id,
        label: (i.data as unknown as TimerData).label,
        end: (i.data as unknown as TimerData).end,
      }));
    const changed = ctx.lastVisit
      ? blocks.filter((b) => b.touched > (ctx.lastVisit ?? 0)).length
      : 0;
    return buildBrief({
      now: t,
      timeZone: ctx.timeZone,
      blocks,
      timers,
      memory: ctx.wisp.memory.toArray().map((m) => m.text),
      oneThing:
        one && ctx.editor.store.has(one.itemId)
          ? { itemId: one.itemId, label: ctx.editor.label(one.itemId) }
          : null,
      lastVisit: ctx.lastVisit,
      sessionStart: ctx.sessionStart,
      changedSince: changed,
    });
  };
  const [brief, setBrief] = useState(compute);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setBrief(compute()), 250);
    };
    const offStore = ctx.editor.store.subscribe(later);
    ctx.wisp.memory.observe(later);
    ctx.wisp.state.observe(later);
    const offClock = subscribeClock(() => setBrief(compute()));
    return () => {
      clearTimeout(timer);
      offStore();
      ctx.wisp.memory.unobserve(later);
      ctx.wisp.state.unobserve(later);
      offClock();
    };
    // compute closes over ctx, which is stable for the page's lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.editor, ctx.wisp]);
  return brief;
}
