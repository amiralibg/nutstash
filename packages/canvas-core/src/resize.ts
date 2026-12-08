import type { Box, Point } from "./math.js";

/** A selection handle: four corners and four edges. */
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const HANDLES: readonly Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export interface ResizeOptions {
  /** Keep the width-to-height ratio (Shift). */
  keepAspect?: boolean;
  /** Resize around the centre instead of the opposite side (Alt). */
  fromCenter?: boolean;
  /** Smallest width and height, in world units. Default 4. */
  min?: number;
}

/** Which way a handle moves each axis: -1 the start edge, 1 the end edge, 0 neither. */
export function handleAxes(handle: Handle): { hx: -1 | 0 | 1; hy: -1 | 0 | 1 } {
  return {
    hx: handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0,
    hy: handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0,
  };
}

/** Where a handle sits on a box. */
export function handlePoint(box: Box, handle: Handle): Point {
  const { hx, hy } = handleAxes(handle);
  return { x: box.x + ((hx + 1) / 2) * box.w, y: box.y + ((hy + 1) / 2) * box.h };
}

/**
 * The box after dragging `handle` of `start` to `p`. Edges change one dimension, corners
 * both; `keepAspect` keeps the ratio (an edge then grows the other side evenly about the
 * middle); `fromCenter` moves opposite sides together. Never flips or shrinks below `min`.
 */
export function resizeBox(start: Box, handle: Handle, p: Point, opts: ResizeOptions = {}): Box {
  const { hx, hy } = handleAxes(handle);
  const min = opts.min ?? 4;
  const cx = start.x + start.w / 2,
    cy = start.y + start.h / 2;
  const size = (h: -1 | 0 | 1, v: number, lo: number, len: number, c: number) => {
    if (h === 0) return len;
    const raw = opts.fromCenter ? 2 * (v - c) * h : (v - (h > 0 ? lo : lo + len)) * h;
    return Math.max(min, raw);
  };
  let w = size(hx, p.x, start.x, start.w, cx);
  let h = size(hy, p.y, start.y, start.h, cy);
  if (opts.keepAspect && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    if (hx && hy) {
      const f = Math.max(w / start.w, h / start.h);
      w = start.w * f;
      h = start.h * f;
    } else if (hx) h = w / ratio;
    else w = h * ratio;
  }
  const place = (hAx: -1 | 0 | 1, lo: number, len: number, c: number, next: number) => {
    if (opts.fromCenter || (hAx === 0 && next !== len)) return c - next / 2;
    if (hAx === 0) return lo;
    return hAx > 0 ? lo : lo + len - next;
  };
  return {
    x: place(hx, start.x, start.w, cx, w),
    y: place(hy, start.y, start.h, cy, h),
    w,
    h,
  };
}

/**
 * Maps a box inside `from` to where it lands when `from` becomes `to` (positions and sizes
 * scale with it).
 */
export function mapBox(b: Box, from: Box, to: Box): Box {
  const sx = to.w / Math.max(from.w, 1e-9),
    sy = to.h / Math.max(from.h, 1e-9);
  return { x: to.x + (b.x - from.x) * sx, y: to.y + (b.y - from.y) * sy, w: b.w * sx, h: b.h * sy };
}
