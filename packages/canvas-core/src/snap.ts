import type { Camera } from "./camera.js";
import { Signal } from "./emitter.js";
import type { ItemSnapshot } from "./item-type.js";
import { expandBox, type Box, type Point } from "./math.js";
import { handleAxes, resizeBox, type Handle, type ResizeOptions } from "./resize.js";
import type { Store } from "./store.js";

/**
 * An alignment guide in world space. `axis: "x"` is a vertical line at `x = at` running from
 * `y = from` to `y = to`; `axis: "y"` is a horizontal line.
 */
export interface Guide {
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
}

export interface SnapResult {
  /** Extra offset that lines the box up. */
  dx: number;
  dy: number;
  guides: Guide[];
}

export type Direction = "left" | "right" | "up" | "down";

const EPS = 0.5;

const xs = (b: Box) => [b.x, b.x + b.w / 2, b.x + b.w];
const ys = (b: Box) => [b.y, b.y + b.h / 2, b.y + b.h];

/** Smallest offset that puts one of `moving`'s anchors on a target anchor, within `threshold`. */
function bestOffset(moving: number[], targets: readonly number[][], threshold: number): number {
  let best = 0;
  let bestAbs = threshold + 1e-9;
  for (const anchors of targets)
    for (const t of anchors)
      for (const m of moving) {
        const d = t - m;
        const a = Math.abs(d);
        if (a < bestAbs) {
          bestAbs = a;
          best = d;
        }
      }
  return bestAbs <= threshold ? best : 0;
}

function guidesFor(
  axis: "x" | "y",
  moved: Box,
  targets: readonly Box[],
  snapped: boolean,
): Guide[] {
  if (!snapped) return [];
  const along = axis === "x" ? xs : ys;
  const span = (box: Box): [number, number] =>
    axis === "x" ? [box.y, box.y + box.h] : [box.x, box.x + box.w];
  const lines = new Map<number, [number, number]>();
  const mine = along(moved);
  const [m0, m1] = span(moved);
  for (const t of targets) {
    const [t0, t1] = span(t);
    for (const a of along(t)) {
      if (!mine.some((m) => Math.abs(m - a) < EPS)) continue;
      const key = Math.round(a * 2) / 2;
      const cur = lines.get(key) ?? [m0, m1];
      lines.set(key, [Math.min(cur[0], t0), Math.max(cur[1], t1)]);
    }
  }
  return [...lines].map(([at, [from, to]]) => ({ axis, at, from, to }));
}

/**
 * Lines `moving` up with `targets`: left, centre and right against the same on each target,
 * and top, middle and bottom likewise. Each axis snaps on its own when an anchor pair is
 * within `threshold` (world units).
 */
export function snapMove(moving: Box, targets: readonly Box[], threshold: number): SnapResult {
  if (!targets.length) return { dx: 0, dy: 0, guides: [] };
  const dx = bestOffset(xs(moving), targets.map(xs), threshold);
  const dy = bestOffset(ys(moving), targets.map(ys), threshold);
  const xHit = Math.abs(dx) > 0 || hasExact(xs(moving), targets.map(xs));
  const yHit = Math.abs(dy) > 0 || hasExact(ys(moving), targets.map(ys));
  const moved = { ...moving, x: moving.x + dx, y: moving.y + dy };
  return {
    dx,
    dy,
    guides: [...guidesFor("x", moved, targets, xHit), ...guidesFor("y", moved, targets, yHit)],
  };
}

/**
 * Resizes `start` by dragging `handle` to `p` (see {@link resizeBox}), snapping the edges
 * the handle moves to the left, centre and right (top, middle, bottom) of `targets` within
 * `threshold`. Snapping nudges the pointer, so aspect and centre options still hold.
 */
export function snapResize(
  start: Box,
  handle: Handle,
  p: Point,
  opts: ResizeOptions,
  targets: readonly Box[],
  threshold: number,
): { box: Box; guides: Guide[] } {
  const box = resizeBox(start, handle, p, opts);
  if (!targets.length) return { box, guides: [] };
  const { hx, hy } = handleAxes(handle);
  // The edge under the pointer.
  const edge = (h: -1 | 0 | 1, lo: number, len: number) => (h > 0 ? lo + len : lo);
  const off = (h: -1 | 0 | 1, at: number, anchors: number[][]) =>
    h === 0 ? 0 : bestOffset([at], anchors, threshold);
  const dx = off(hx, edge(hx, box.x, box.w), targets.map(xs));
  const dy = off(hy, edge(hy, box.y, box.h), targets.map(ys));
  if (!dx && !dy) {
    const exactX = hx !== 0 && hasExact([edge(hx, box.x, box.w)], targets.map(xs));
    const exactY = hy !== 0 && hasExact([edge(hy, box.y, box.h)], targets.map(ys));
    return {
      box,
      guides: [...guidesFor("x", box, targets, exactX), ...guidesFor("y", box, targets, exactY)],
    };
  }
  // With fromCenter both edges move by the pointer's offset, so the dragged edge moves by it too.
  const snapped = resizeBox(start, handle, { x: p.x + dx, y: p.y + dy }, opts);
  return {
    box: snapped,
    guides: [
      ...guidesFor("x", snapped, targets, dx !== 0),
      ...guidesFor("y", snapped, targets, dy !== 0),
    ],
  };
}

function hasExact(moving: number[], targets: readonly number[][]): boolean {
  return targets.some((a) => a.some((t) => moving.some((m) => Math.abs(t - m) < EPS)));
}

/**
 * The item whose centre lies closest to `from` in `dir`, favouring items in line with it:
 * distance along the direction plus twice the sideways offset. Null when nothing lies that way.
 */
export function nearestInDirection(
  from: Box,
  items: Iterable<{ id: string; box: Box }>,
  dir: Direction,
): string | null {
  const cx = from.x + from.w / 2,
    cy = from.y + from.h / 2;
  const horizontal = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const { id, box } of items) {
    const px = box.x + box.w / 2 - cx,
      py = box.y + box.h / 2 - cy;
    const main = (horizontal ? px : py) * sign;
    const side = Math.abs(horizontal ? py : px);
    if (main <= 1) continue;
    const score = main + side * 2;
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

export interface SnappingOptions {
  /** Snap distance in screen pixels. Default 6. */
  threshold?: number;
  /** Which items others line up with. Default: everything except ink strokes. */
  targets?: (item: ItemSnapshot) => boolean;
}

/**
 * Snapping while moving and resizing items, with alignment guides. Tools call `begin` when a drag starts,
 * `move` on every step and `end` when it finishes; the renderer draws `guides`.
 */
export class Snapping {
  enabled: boolean;
  /** Snap distance in screen pixels. */
  threshold: number;
  private readonly isTarget: (item: ItemSnapshot) => boolean;
  private targets: Box[] = [];
  private current: readonly Guide[] = [];
  private readonly signal = new Signal();

  constructor(
    private readonly store: Store,
    private readonly camera: Camera,
    options: boolean | SnappingOptions = true,
  ) {
    const opts = typeof options === "object" ? options : {};
    this.enabled = options !== false;
    this.threshold = opts.threshold ?? 6;
    this.isTarget = opts.targets ?? ((it) => it.type !== "ink");
  }

  /** Guides to draw right now (world space). Empty outside a snapped drag. */
  get guides(): readonly Guide[] {
    return this.current;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.setGuides([]);
  }

  /** Collects what the moving `ids` can line up with: items around the viewport. */
  begin(ids: readonly string[]): void {
    const skip = new Set(ids);
    const vp = this.camera.viewport();
    this.targets = [];
    for (const id of this.store.query(expandBox(vp, vp.w * 0.5, vp.h * 0.5))) {
      if (skip.has(id)) continue;
      const it = this.store.get(id);
      const b = it && this.isTarget(it) ? this.store.bounds(id) : undefined;
      if (b) this.targets.push(b);
    }
  }

  /**
   * The extra offset that lines `box` (where the moving items would land) up with their
   * neighbours. `bypass` (the mod key held) skips snapping for this step.
   */
  move(box: Box, bypass = false): { dx: number; dy: number } {
    if (!this.enabled || bypass) {
      this.setGuides([]);
      return { dx: 0, dy: 0 };
    }
    const r = snapMove(box, this.targets, this.threshold / this.camera.get().z);
    this.setGuides(r.guides);
    return { dx: r.dx, dy: r.dy };
  }

  /**
   * The box a resize lands on, with its moving edges snapped to neighbours and guides set.
   * `bypass` (the mod key held) skips snapping for this step.
   */
  resize(start: Box, handle: Handle, p: Point, opts: ResizeOptions, bypass = false): Box {
    if (!this.enabled || bypass) {
      this.setGuides([]);
      return resizeBox(start, handle, p, opts);
    }
    const r = snapResize(
      start,
      handle,
      p,
      opts,
      this.targets,
      this.threshold / this.camera.get().z,
    );
    this.setGuides(r.guides);
    return r.box;
  }

  end(): void {
    this.targets = [];
    this.setGuides([]);
  }

  subscribe = (cb: () => void): (() => void) => this.signal.subscribe(cb);

  private setGuides(g: readonly Guide[]): void {
    if (!g.length && !this.current.length) return;
    this.current = g;
    this.signal.notify();
  }
}
