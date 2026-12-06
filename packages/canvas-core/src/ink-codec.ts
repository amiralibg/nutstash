import { distToSegment, type Box, type Point } from "./math.js";

/** A raw input point: x, y and pressure in 0..1. */
export interface InkPoint extends Point {
  p: number;
}

/**
 * Ramer–Douglas–Peucker simplification. Keeps the first and last points and every point
 * further than `tolerance` from the simplified line. Iterative, so long strokes can't
 * overflow the stack.
 */
export function simplify<T extends Point>(points: readonly T[], tolerance: number): T[] {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number];
    let maxD = 0,
      idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distToSegment(points[i] as T, points[a] as T, points[b] as T);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx !== -1 && maxD > tolerance) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Fixed-point scale: coordinates are stored in tenths of a world pixel. */
const SCALE = 10;
const FLAG_PRESSURE = 1;

function pushVarint(out: number[], n: number): void {
  // zigzag, then LEB128
  let z = n >= 0 ? n * 2 : -n * 2 - 1;
  while (z >= 0x80) {
    out.push((z & 0x7f) | 0x80);
    z = Math.floor(z / 128);
  }
  out.push(z);
}

function readVarint(buf: Uint8Array, pos: { i: number }): number {
  let result = 0,
    mul = 1,
    byte: number;
  do {
    byte = buf[pos.i++] ?? 0;
    result += (byte & 0x7f) * mul;
    mul *= 128;
  } while (byte & 0x80);
  return result % 2 === 0 ? result / 2 : -(result + 1) / 2;
}

/**
 * Packs points, relative to `origin`, into a compact byte array: a flags byte, a count,
 * then zigzag-varint deltas in tenths of a pixel, plus one pressure byte per point when
 * `withPressure` is set. A typical stroke takes 2–4 bytes per point.
 */
export function encodePoints(
  points: readonly InkPoint[],
  origin: Point,
  withPressure: boolean,
): Uint8Array {
  const out: number[] = [withPressure ? FLAG_PRESSURE : 0];
  pushVarint(out, points.length);
  let px = 0,
    py = 0;
  for (const pt of points) {
    const x = Math.round((pt.x - origin.x) * SCALE),
      y = Math.round((pt.y - origin.y) * SCALE);
    pushVarint(out, x - px);
    pushVarint(out, y - py);
    px = x;
    py = y;
    if (withPressure) out.push(Math.round(Math.max(0, Math.min(1, pt.p)) * 255));
  }
  return Uint8Array.from(out);
}

/** Inverse of {@link encodePoints}. Points come back relative to the origin used. */
export function decodePoints(buf: Uint8Array): { points: InkPoint[]; pressure: boolean } {
  if (buf.length === 0) return { points: [], pressure: false };
  const pos = { i: 0 };
  const flags = buf[pos.i++] ?? 0;
  const pressure = (flags & FLAG_PRESSURE) !== 0;
  const n = readVarint(buf, pos);
  const points: InkPoint[] = new Array(n);
  let x = 0,
    y = 0;
  for (let k = 0; k < n; k++) {
    x += readVarint(buf, pos);
    y += readVarint(buf, pos);
    const p = pressure ? (buf[pos.i++] ?? 128) / 255 : 0.5;
    points[k] = { x: x / SCALE, y: y / SCALE, p };
  }
  return { points, pressure };
}

/** Bounding box of a set of points. */
export function pointsBounds(points: readonly Point[]): Box {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
