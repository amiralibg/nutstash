import type { InkPoint } from "./ink-codec.js";
import type { Point } from "./math.js";

/** The hand-drawn shapes the shape tools make. */
export type ShapeKind = "rect" | "ellipse" | "arrow";

/** Where an arrow end is attached: an item, and where on it (0–1 across its bounds). */
export interface ShapeBinding {
  id: string;
  u: number;
  v: number;
}

/**
 * What makes an ink item a shape: its kind, the seed of its wobble, and the two points it
 * was dragged between (item-local, like the ink points). Rectangles and ellipses fill the
 * box between them; an arrow runs from `from` to `to`. Arrow ends may be bound to items.
 */
export interface ShapeData {
  kind: ShapeKind;
  seed: number;
  from: Point;
  to: Point;
  start?: ShapeBinding | null;
  end?: ShapeBinding | null;
}

/** mulberry32: a small seeded PRNG, so a shape draws the same on every client and render. */
export function seededRandom(seed: number): () => number {
  let a = Math.floor(seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth wobble along a stroke: two seeded sine waves, `amp` world pixels at most. */
function wobble(rnd: () => number, amp: number) {
  const p1 = rnd() * 6.283,
    p2 = rnd() * 6.283;
  const k1 = 1.5 + rnd() * 1.5,
    k2 = 4 + rnd() * 3;
  return (t: number) =>
    amp * (0.65 * Math.sin(t * 6.283 * k1 + p1) + 0.35 * Math.sin(t * 6.283 * k2 + p2));
}

const STEP = 8;

/**
 * Jittered points for a shape dragged from `a` to `b` (world or local, as given): a
 * rectangle drawn in one go round its corners with the ends crossing, an ellipse whose ends
 * overlap, or an arrow with a slight bow and a two-barbed head drawn tip-first. The same
 * seed gives the same points, so shapes don't change on re-render or on another client.
 */
export function shapePoints(kind: ShapeKind, a: Point, b: Point, seed: number): InkPoint[] {
  const rnd = seededRandom(seed);
  const out: InkPoint[] = [];
  const push = (x: number, y: number) => out.push({ x, y, p: 0.5 });
  if (kind === "arrow") {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len,
      uy = dy / len;
    const bow = (rnd() - 0.5) * Math.min(0.06 * len, 14);
    const wob = wobble(rnd, Math.min(1.6, len / 120));
    const n = Math.max(2, Math.ceil(len / STEP));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const off = bow * Math.sin(Math.PI * t) + wob(t) * Math.sin(Math.PI * t);
      push(a.x + dx * t - uy * off, a.y + dy * t + ux * off);
    }
    // The head: back from the tip on either side, drawn tip → barb → tip → barb.
    const head = Math.min(26, 10 + len * 0.12);
    const spread = (26 + rnd() * 6) * (Math.PI / 180);
    const tip = out[out.length - 1]!;
    // Aim the head along the end of the shaft, not the chord, so a bowed arrow looks right.
    const prev = out[Math.max(0, out.length - 4)]!;
    const ang = Math.atan2(tip.y - prev.y, tip.x - prev.x);
    const barb = (side: number) => {
      const t = ang + Math.PI + side * spread;
      return {
        x: tip.x + Math.cos(t) * head * (0.92 + rnd() * 0.16),
        y: tip.y + Math.sin(t) * head,
      };
    };
    const b1 = barb(1),
      b2 = barb(-1);
    const seg = (p: Point, q: Point, steps: number) => {
      for (let i = 1; i <= steps; i++)
        push(p.x + ((q.x - p.x) * i) / steps, p.y + ((q.y - p.y) * i) / steps);
    };
    seg(tip, b1, 3);
    seg(b1, tip, 3);
    seg(tip, b2, 3);
    return out;
  }
  const x0 = Math.min(a.x, b.x),
    y0 = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x),
    h = Math.abs(b.y - a.y);
  const size = Math.max(1, Math.min(w, h));
  const wob = wobble(rnd, Math.min(2.4, 0.5 + size * 0.012));
  if (kind === "ellipse") {
    const cx = x0 + w / 2,
      cy = y0 + h / 2;
    const start = rnd() * 6.283;
    const sweep = 6.283 + 0.25 + rnd() * 0.2; // the ends overlap a little
    const n = Math.max(16, Math.ceil((Math.PI * (w + h)) / 2 / STEP));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const ang = start + sweep * t;
      // The pen drifts outward as it comes round, so the ends cross rather than meet.
      const r = 1 + wob(t) / Math.max(1, size / 2) + 0.025 * t;
      push(cx + Math.cos(ang) * (w / 2) * r, cy + Math.sin(ang) * (h / 2) * r);
    }
    return out;
  }
  // Rectangle: corners in order from the top left, round once and a bit past the start.
  const corners = [
    { x: x0, y: y0 },
    { x: x0 + w, y: y0 },
    { x: x0 + w, y: y0 + h },
    { x: x0, y: y0 + h },
  ];
  const per = 2 * (w + h) || 1;
  const overshoot = Math.min(0.08 * per, 24 + rnd() * 12);
  let s = 0;
  const total = per + overshoot;
  const at = (d: number) => {
    let r = d % per;
    for (let i = 0; i < 4; i++) {
      const p = corners[i]!,
        q = corners[(i + 1) % 4]!;
      const L = Math.hypot(q.x - p.x, q.y - p.y);
      if (r <= L || i === 3) {
        const t = L ? r / L : 0;
        // Outward normal of this side.
        const nx = i === 1 ? 1 : i === 3 ? -1 : 0,
          ny = i === 0 ? -1 : i === 2 ? 1 : 0;
        return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, nx, ny };
      }
      r -= L;
    }
    return { x: x0, y: y0, nx: 0, ny: -1 };
  };
  for (; s <= total; s += STEP) {
    const t = s / total;
    const q = at(s);
    // The start sits a touch inside and the overshoot a touch outside: the ends cross.
    const o = wob(t) + (s > per ? 2 + (s - per) * 0.08 : s < STEP * 2 ? -1.5 : 0);
    push(q.x + q.nx * o, q.y + q.ny * o);
  }
  return out;
}

/** Shift while dragging: a square or circle, or an arrow at a multiple of 15°. */
export function constrainShape(kind: ShapeKind, a: Point, b: Point): Point {
  if (kind === "arrow") {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const step = Math.PI / 12;
    const ang = Math.round(Math.atan2(dy, dx) / step) * step;
    return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
  }
  const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  return { x: a.x + Math.sign(b.x - a.x || 1) * s, y: a.y + Math.sign(b.y - a.y || 1) * s };
}
