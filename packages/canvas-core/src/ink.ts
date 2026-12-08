import { getStroke } from "perfect-freehand";
import { decodePoints, encodePoints, pointsBounds, simplify, type InkPoint } from "./ink-codec.js";
import { anyObject, defineItemType, type ItemSnapshot } from "./item-type.js";
import { distToSegment, type Box, type Point } from "./math.js";
import { shapePoints, type ShapeData, type ShapeKind } from "./shapes.js";

/** Data of the built-in `ink` item type. Points are relative to the item's x/y. */
export interface InkData {
  /** Encoded with {@link encodePoints}. */
  points: Uint8Array;
  /** Pen diameter in world pixels at scale 1. */
  size: number;
  /** Any CSS colour; null means the canvas ink colour (`--canvas-ink`). */
  color: string | null;
  /** Fill colour for closed shapes, or null. */
  fill: string | null;
  /** Whether points carry real pen pressure. */
  pressure: boolean;
  /** Set when the stroke is a hand-drawn shape; its points are generated from this. */
  shape?: ShapeData | null;
  /** Drawn with an even pen (no taper): shapes, and strokes that were shapes. */
  even?: boolean;
}

const decoded = new WeakMap<Uint8Array, InkPoint[]>();
const paths = new WeakMap<Uint8Array, Map<number, string>>();

/** Decoded points of an ink item, cached per byte array. */
export function inkPoints(data: Pick<InkData, "points">): InkPoint[] {
  let pts = decoded.get(data.points);
  if (!pts) {
    pts = decodePoints(data.points).points;
    decoded.set(data.points, pts);
  }
  return pts;
}

function outlineToPath(outline: number[][]): string {
  if (outline.length < 2) return "";
  const f = (n: number) => n.toFixed(1);
  const first = outline[0] as number[];
  let d = `M${f(first[0] as number)} ${f(first[1] as number)}Q`;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as number[],
      b = outline[(i + 1) % outline.length] as number[];
    d += `${f(a[0] as number)} ${f(a[1] as number)} ${f(((a[0] as number) + (b[0] as number)) / 2)} ${f(((a[1] as number) + (b[1] as number)) / 2)} `;
  }
  return d + "Z";
}

/**
 * SVG path data for an ink item, in item-local coordinates. Built with perfect-freehand
 * and cached per stroke and level of detail (`simplified` skips the pressure outline).
 */
export function inkPath(data: InkData, simplified = false): string {
  let byLod = paths.get(data.points);
  if (!byLod) paths.set(data.points, (byLod = new Map()));
  const key = simplified ? 1 : 0;
  let d = byLod.get(key);
  if (d === undefined) {
    const pts = inkPoints(data);
    if (simplified) {
      const s = simplify(pts, data.size);
      d = s.length ? "M" + s.map((p) => `${p.x.toFixed(0)} ${p.y.toFixed(0)}`).join("L") : "";
    } else {
      // Shapes are drawn with a steadier pen: even width, corners that stay corners.
      const shape = !!data.shape || data.even === true;
      const outline = getStroke(
        pts.map((p) => [p.x, p.y, p.p]),
        {
          size: data.size,
          thinning: shape ? 0.15 : data.pressure ? 0.6 : 0.5,
          smoothing: shape ? 0.3 : 0.5,
          streamline: shape ? 0.12 : 0.4,
          simulatePressure: !data.pressure && !shape,
          last: true,
        },
      );
      d = outlineToPath(outline);
    }
    byLod.set(key, d);
  }
  return d;
}

/** Simplification tolerance in world pixels at zoom 1. */
export const INK_TOLERANCE = 0.6;

/**
 * Turns raw world-space input into an ink item: simplified, origin at the top-left of
 * the points, encoded.
 */
export function inkFromPoints(
  raw: readonly InkPoint[],
  opts: {
    size: number;
    color?: string | null;
    fill?: string | null;
    pressure: boolean;
    zoom?: number;
  },
): { x: number; y: number; w: number; h: number; data: InkData } {
  const pts = simplify(raw, INK_TOLERANCE / (opts.zoom ?? 1));
  const b = pointsBounds(pts);
  return {
    x: b.x,
    y: b.y,
    w: b.w,
    h: b.h,
    data: {
      points: encodePoints(pts, { x: b.x, y: b.y }, opts.pressure),
      size: opts.size,
      color: opts.color ?? null,
      fill: opts.fill ?? null,
      pressure: opts.pressure,
    },
  };
}

function inkBounds(item: ItemSnapshot<InkData>): Box {
  const pad = (item.data.size / 2 + 1) * item.scale;
  return {
    x: item.x - pad,
    y: item.y - pad,
    w: item.w * item.scale + 2 * pad,
    h: item.h * item.scale + 2 * pad,
  };
}

/** True when `p` (world) is within `tolerance` of the stroke. */
export function hitTestInk(item: ItemSnapshot<InkData>, p: Point, tolerance: number): boolean {
  const pts = inkPoints(item.data);
  const lx = (p.x - item.x) / item.scale,
    ly = (p.y - item.y) / item.scale;
  const r = (item.data.size / 2 + tolerance) / 1;
  const local = { x: lx, y: ly };
  if (pts.length === 1) {
    const only = pts[0] as InkPoint;
    return Math.hypot(only.x - lx, only.y - ly) <= r;
  }
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(local, pts[i - 1] as InkPoint, pts[i] as InkPoint) <= r) return true;
  }
  return false;
}

/**
 * An ink item for a shape dragged from `from` to `to` (world points): jittered points from
 * {@link shapePoints}, with the shape recorded (item-local) so it can be redrawn at any size.
 */
export function inkFromShape(
  kind: ShapeKind,
  from: Point,
  to: Point,
  opts: {
    seed: number;
    size: number;
    color?: string | null;
    fill?: string | null;
    start?: ShapeData["start"];
    end?: ShapeData["end"];
  },
): { x: number; y: number; w: number; h: number; data: InkData } {
  // Not simplified: the even spacing of the points is what keeps the pen steady.
  const pts = shapePoints(kind, from, to, opts.seed);
  const b = pointsBounds(pts);
  const ink = {
    x: b.x,
    y: b.y,
    w: b.w,
    h: b.h,
    data: {
      points: encodePoints(pts, { x: b.x, y: b.y }, false),
      size: opts.size,
      color: opts.color ?? null,
      fill: opts.fill ?? null,
      pressure: false,
      even: true,
    } as InkData,
  };
  const local = (p: Point) => ({ x: p.x - ink.x, y: p.y - ink.y });
  ink.data.shape = {
    kind,
    seed: opts.seed,
    from: local(from),
    to: local(to),
    start: opts.start ?? null,
    end: opts.end ?? null,
  };
  return ink;
}

/** World positions of a shape item's two drag points. */
export function shapeEnds(item: ItemSnapshot<InkData>): { from: Point; to: Point } | null {
  const sh = item.data.shape;
  if (!sh) return null;
  const s = item.scale;
  return {
    from: { x: item.x + sh.from.x * s, y: item.y + sh.from.y * s },
    to: { x: item.x + sh.to.x * s, y: item.y + sh.to.y * s },
  };
}

/** Redraws a shape item between two world points, keeping its seed, pen and colours. */
export function redrawShape(item: ItemSnapshot<InkData>, from: Point, to: Point) {
  const d = item.data;
  const sh = d.shape!;
  const ink = inkFromShape(sh.kind, from, to, {
    seed: sh.seed,
    size: d.size * item.scale,
    color: d.color,
    fill: d.fill,
    start: sh.start,
    end: sh.end,
  });
  return {
    x: ink.x,
    y: ink.y,
    w: ink.w,
    h: ink.h,
    scale: 1,
    data: { points: ink.data.points, size: ink.data.size, shape: ink.data.shape ?? null },
  };
}

/**
 * Fits an ink item to a new world box by moving its points, so a stroke stretches without
 * its pen getting wider or thinner. The item ends at scale 1 with the pen size it showed.
 */
export function resizeInk(item: ItemSnapshot<InkData>, to: Box) {
  const s = item.scale;
  const ends = shapeEnds(item);
  if (ends) {
    // Shapes are redrawn at the new size, so their wobble stays the size of a pen's.
    const g = { x: item.x, y: item.y, w: item.w * s, h: item.h * s };
    const map = (p: Point) => ({
      x: to.x + (g.w ? ((p.x - g.x) * to.w) / g.w : 0),
      y: to.y + (g.h ? ((p.y - g.y) * to.h) / g.h : 0),
    });
    return redrawShape(item, map(ends.from), map(ends.to));
  }
  const sx = item.w > 0 ? to.w / (item.w * s) : 1,
    sy = item.h > 0 ? to.h / (item.h * s) : 1;
  const pts = inkPoints(item.data).map((p) => ({ x: p.x * s * sx, y: p.y * s * sy, p: p.p }));
  return {
    x: to.x,
    y: to.y,
    w: item.w * s * sx,
    h: item.h * s * sy,
    scale: 1,
    data: {
      points: encodePoints(pts, { x: 0, y: 0 }, item.data.pressure),
      size: item.data.size * s,
    },
  };
}

/** The built-in ink type. Drawn by the engine in its SVG layer, so `render` is unused. */
export const inkType = defineItemType<InkData, null>({
  type: "ink",
  version: 1,
  layer: "ink",
  schema: anyObject<InkData>(),
  create: (init) => ({
    points: init.points ?? new Uint8Array(),
    size: init.size ?? 4,
    color: init.color ?? null,
    fill: init.fill ?? null,
    pressure: init.pressure ?? false,
    shape: init.shape ?? null,
    even: init.even ?? false,
  }),
  bounds: inkBounds,
  render: null,
  label: () => "Drawing",
  hitTest: hitTestInk,
  resize: "box",
  resizeTo: resizeInk,
  clipboard: { toText: () => "" },
});
