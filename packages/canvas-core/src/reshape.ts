import { Signal } from "./emitter.js";
import { encodePoints, pointsBounds, simplify, type InkPoint } from "./ink-codec.js";
import { inkPoints, type InkData } from "./ink.js";
import type { ItemSnapshot } from "./item-type.js";
import type { Point } from "./math.js";
import type { Selection } from "./selection.js";
import type { Store } from "./store.js";

/** At most this many points to drag along an outline. */
export const MAX_RESHAPE_POINTS = 24;
/** At least this many, when the stroke has them. */
export const MIN_RESHAPE_POINTS = 5;

/**
 * Indices of the points worth dragging: the stroke simplified (Ramer–Douglas–Peucker) with
 * a growing tolerance until at most `max` remain. The ends are always included.
 */
export function reshapeHandles(points: readonly Point[], max = MAX_RESHAPE_POINTS): number[] {
  if (points.length <= max) {
    // Short strokes: every point, thinned to about `max`.
    const step = Math.max(1, Math.round(points.length / max));
    const out: number[] = [];
    for (let i = 0; i < points.length; i += step) out.push(i);
    if (out.at(-1) !== points.length - 1 && points.length) out.push(points.length - 1);
    return out;
  }
  const b = pointsBounds(points);
  const tagged = points.map((p, i) => ({ x: p.x, y: p.y, i }));
  let tol = Math.max(b.w, b.h) / 200 || 0.5;
  let kept = simplify(tagged, tol);
  while (kept.length > max) {
    tol *= 1.4;
    kept = simplify(tagged, tol);
  }
  // Too few (a near-perfect shape simplifies to its corners): add evenly spaced points.
  if (kept.length < MIN_RESHAPE_POINTS) {
    const set = new Set(kept.map((p) => p.i));
    const n = Math.min(max, Math.max(MIN_RESHAPE_POINTS * 2, kept.length));
    for (let k = 0; k <= n; k++) set.add(Math.round((k / n) * (points.length - 1)));
    return [...set].sort((x, y) => x - y);
  }
  return kept.map((p) => p.i);
}

/**
 * Moves the point at `handles[k]` by `delta` and bends the outline smoothly around it: points
 * between it and the neighbouring handles follow with a cosine falloff by distance along the
 * stroke, so the neighbours stay put and nothing kinks.
 */
export function bendPoints<T extends Point>(
  points: readonly T[],
  handles: readonly number[],
  k: number,
  delta: Point,
): T[] {
  const h = handles[k]!;
  const lo = handles[k - 1] ?? 0,
    hi = handles[k + 1] ?? points.length - 1;
  // Arc length from the start, for distances along the stroke.
  const arc = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++)
    arc[i] =
      arc[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  const out = points.slice();
  for (let i = lo; i <= hi; i++) {
    const span = i < h ? arc[h]! - arc[lo]! : arc[hi]! - arc[h]!;
    const t = span > 0 ? Math.abs(arc[i]! - arc[h]!) / span : i === h ? 0 : 1;
    const w = i === h ? 1 : t >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * t));
    if (w > 0)
      out[i] = { ...points[i]!, x: points[i]!.x + delta.x * w, y: points[i]!.y + delta.y * w };
  }
  return out;
}

/** World points of an ink item. */
export function worldInkPoints(item: ItemSnapshot<InkData>): InkPoint[] {
  return inkPoints(item.data).map((p) => ({
    x: item.x + p.x * item.scale,
    y: item.y + p.y * item.scale,
    p: p.p,
  }));
}

/**
 * Point editing for ink: `start(id)` shows draggable points along a stroke or loop, a drag
 * bends the outline around the point (one undo step, through the select tool), and `stop()`
 * (Escape, a click elsewhere, a different selection) leaves. A shape that is reshaped becomes
 * a freehand stroke.
 */
export class Reshape {
  private current: { id: string; handles: number[] } | null = null;
  private drag: { k: number; points: InkPoint[]; item: ItemSnapshot<InkData> } | null = null;
  private readonly signal = new Signal();

  constructor(
    private readonly store: Store,
    selection: Selection,
  ) {
    selection.subscribe(() => {
      if (this.current && !selection.has(this.current.id)) this.stop();
    });
    store.events.on("change", (c) => {
      if (this.current && c.removed.has(this.current.id)) this.stop();
    });
  }

  /** The item being reshaped, if any. */
  get id(): string | null {
    return this.current?.id ?? null;
  }

  /** World positions of the draggable points. */
  get points(): Point[] {
    const it = this.current && this.store.get<InkData>(this.current.id);
    if (!it) return [];
    const pts = worldInkPoints(it);
    return this.current!.handles.map((i) => pts[i]!).filter(Boolean);
  }

  /** Enters reshaping for an ink item. Returns false for anything else. */
  start(id: string): boolean {
    const it = this.store.get<InkData>(id);
    if (!it || it.type !== "ink") return false;
    this.current = { id, handles: reshapeHandles(inkPoints(it.data)) };
    this.signal.notify();
    return true;
  }

  stop(): void {
    if (!this.current) return;
    this.current = null;
    this.drag = null;
    this.signal.notify();
  }

  /** Starts dragging point `k` (the select tool wraps the drag in one undo step). */
  beginDrag(k: number): void {
    const it = this.current && this.store.get<InkData>(this.current.id);
    if (!it) return;
    this.drag = { k, points: worldInkPoints(it), item: it };
  }

  /** Moves the dragged point by `delta` (world) from where the drag started. */
  dragBy(delta: Point): void {
    const d = this.drag;
    if (!d || !this.current) return;
    const pts = bendPoints(d.points, this.current.handles, d.k, delta);
    const b = pointsBounds(pts);
    const data = d.item.data;
    this.store.update<InkData>(d.item.id, {
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      scale: 1,
      data: {
        points: encodePoints(pts, { x: b.x, y: b.y }, data.pressure),
        size: data.size * d.item.scale,
        shape: null,
      },
    });
  }

  endDrag(): void {
    this.drag = null;
  }

  subscribe = (cb: () => void): (() => void) => this.signal.subscribe(cb);
}
