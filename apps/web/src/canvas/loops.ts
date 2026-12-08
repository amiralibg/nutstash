import {
  inkFromPoints,
  inkPoints,
  type Editor,
  type InkData,
  type InkPoint,
  type ItemSnapshot,
  type Point,
} from "@wisp/canvas-core";
import { inPolygon, LOOP_HUES, loopOutline as outlineAround, parseLine } from "@wisp/shared";
import type { TextData } from "./types/text.js";

/** A stroke reads as a closed loop when it is long, roomy and ends near where it began. */
export function isClosedLoop(pts: readonly Point[]): boolean {
  if (pts.length < 8) return false;
  let len = 0;
  for (let i = 1; i < pts.length; i++)
    len += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs),
    h = Math.max(...ys) - Math.min(...ys);
  const gap = Math.hypot(pts[0]!.x - pts.at(-1)!.x, pts[0]!.y - pts.at(-1)!.y);
  return len > 320 && w > 110 && h > 80 && gap < Math.max(45, len * 0.12);
}

export const loopColors = (hue: number) => ({
  color: `hsl(${hue} 55% 58%)`,
  fill: `hsl(${hue} 75% 60% / 0.13)`,
});

/** A hue not used by another loop yet. */
export function nextHue(editor: Editor): number {
  const used = new Set(
    editor.store
      .all()
      .filter(isLoop)
      .map((l) => Number(l.meta.hue)),
  );
  return LOOP_HUES.find((h) => !used.has(h)) ?? LOOP_HUES[used.size % LOOP_HUES.length]!;
}

export const isLoop = (it: ItemSnapshot): boolean => it.type === "ink" && it.meta.loop === true;

/** Turns a freshly drawn ink item into a loop. */
export function makeLoop(editor: Editor, id: string, hue = nextHue(editor)): void {
  const c = loopColors(hue);
  editor.store.update<InkData>(id, {
    data: { color: c.color, fill: c.fill },
    meta: { loop: true, hue },
  });
}

/** Points of a hand-drawn-looking loop along a box's edge, for imported areas and projects. */
export function loopPointsAround(
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
): InkPoint[] {
  return outlineAround({ x, y, w, h }, seed);
}

/** Input for a loop item around a box. */
export function loopItem(
  x: number,
  y: number,
  w: number,
  h: number,
  hue: number,
  seed: number,
  touched: number,
) {
  const ink = inkFromPoints(loopPointsAround(x, y, w, h, seed), {
    size: 2.4,
    pressure: false,
    ...loopColors(hue),
  });
  return {
    type: "ink" as const,
    ...ink,
    data: { ...ink.data },
    meta: { loop: true, hue, touched },
  };
}

/** World points of a loop's outline. */
export function loopOutline(it: ItemSnapshot): Point[] {
  return inkPoints(it.data as unknown as InkData).map((p) => ({
    x: it.x + p.x * it.scale,
    y: it.y + p.y * it.scale,
  }));
}

/** The innermost loop containing a world point, if any. */
export function loopAt(editor: Editor, p: Point): ItemSnapshot | null {
  let best: ItemSnapshot | null = null;
  let bestArea = Infinity;
  for (const id of editor.store.query({ x: p.x, y: p.y, w: 0, h: 0 })) {
    const it = editor.store.get(id);
    if (!it || !isLoop(it)) continue;
    const area = it.w * it.h * it.scale * it.scale;
    if (area < bestArea && inPolygon(p, loopOutline(it))) {
      best = it;
      bestArea = area;
    }
  }
  return best;
}

/**
 * A loop's name: its own `# heading`, the topmost one directly inside it (headings inside a
 * smaller loop within it name that loop instead).
 */
export function loopName(editor: Editor, loop: ItemSnapshot): string | null {
  const outline = loopOutline(loop);
  const box = editor.store.bounds(loop.id);
  if (!box) return null;
  const area = (l: ItemSnapshot) => l.w * l.h * l.scale * l.scale;
  const inner = editor.store
    .query(box)
    .map((id) => editor.store.get(id))
    .filter((l): l is ItemSnapshot => !!l && l.id !== loop.id && isLoop(l) && area(l) < area(loop));
  let best: { y: number; name: string; own: boolean } | null = null;
  for (const id of editor.store.query(box)) {
    const it = editor.store.get<TextData>(id);
    if (!it || it.type !== "text") continue;
    const h = it.data.lines.find((l) => parseLine(l.text).kind === "heading");
    const p = { x: it.x + 10, y: it.y + 10 };
    if (!h || !inPolygon(p, outline)) continue;
    const own = !inner.some((l) => inPolygon(p, loopOutline(l)));
    if (!best || (own && !best.own) || (own === best.own && it.y < best.y))
      best = { y: it.y, name: parseLine(h.text).body, own };
  }
  return best?.own ? best.name : null;
}
