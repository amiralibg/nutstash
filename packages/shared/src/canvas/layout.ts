import { parseLine } from "./lines.js";

/** An axis-aligned box in world pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A point of a drawn outline (`p` is pen pressure, 0.5 when simulated). */
export interface OutlinePoint {
  x: number;
  y: number;
  p: number;
}

/**
 * Text metrics of a block at scale 1, matching `.text` in the canvas CSS: Geist 19px on
 * 27px lines, wrapping at 24em, headings at 2em. Character widths lean wide on purpose:
 * an estimate that runs long leaves a little air; one that runs short spills text out of
 * its loop.
 */
export const TEXT_METRICS = {
  lineH: 27,
  maxW: 456,
  charW: 10.6,
  headingLineH: 40,
  headingCharW: 20.6,
  headingGap: 7,
  indentW: 22.8,
  taskW: 27,
  stepW: 22,
} as const;

/** Space between a loop's outline and what is inside it. */
export const LOOP_PAD = 40;

/** Rows of `chars` characters of width `cw` in `avail` pixels, with word-wrap waste. */
function rows(chars: number, cw: number, avail: number): number {
  if (chars === 0) return 1;
  // A wrapped row loses about half a word to the break.
  return Math.max(1, Math.ceil((chars * cw) / Math.max(40, avail - 3 * cw)));
}

/**
 * Estimated size of a text block (at `scale`) from its lines, without a DOM. Used where
 * nothing is rendered (the migration, the server's capture path); the canvas measures.
 */
export function estimateTextSize(
  lines: readonly { text: string }[],
  scale = 1,
): { w: number; h: number } {
  const m = TEXT_METRICS;
  let w = 0,
    h = 0;
  for (const line of lines) {
    const p = parseLine(line.text);
    const chars = [...p.body].length;
    if (p.kind === "heading") {
      w = Math.max(w, Math.min(m.maxW, chars * m.headingCharW));
      h += rows(chars, m.headingCharW, m.maxW) * m.headingLineH + m.headingGap;
      continue;
    }
    const prefix =
      p.indent * m.indentW + (p.kind === "task" ? m.taskW : p.kind === "step" ? m.stepW : 0);
    w = Math.max(w, Math.min(m.maxW, prefix + chars * m.charW));
    h += rows(chars, m.charW, m.maxW - prefix) * m.lineH;
  }
  if (!lines.length) h = m.lineH;
  return { w: Math.ceil(w * scale), h: Math.ceil(h * scale) };
}

/** Rows of boxes, left to right then down, never wider than `maxW` (unless one box is). */
export function packRows(
  sizes: readonly { w: number; h: number }[],
  opts: { maxW: number; gap: number },
): { at: { x: number; y: number }[]; w: number; h: number } {
  const at: { x: number; y: number }[] = [];
  let x = 0,
    y = 0,
    rowH = 0,
    w = 0;
  for (const s of sizes) {
    if (x > 0 && x + s.w > opts.maxW) {
      x = 0;
      y += rowH + opts.gap;
      rowH = 0;
    }
    at.push({ x, y });
    w = Math.max(w, x + s.w);
    rowH = Math.max(rowH, s.h);
    x += s.w + opts.gap;
  }
  return { at, w, h: sizes.length ? y + rowH : 0 };
}

/** Bounds of several boxes. */
export function unionBoxes(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const padBox = (b: Box, pad: number): Box => ({
  x: b.x - pad,
  y: b.y - pad,
  w: b.w + 2 * pad,
  h: b.h + 2 * pad,
});

export const boxesOverlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Even-odd point-in-polygon. */
export function inPolygon(p: { x: number; y: number }, poly: readonly { x: number; y: number }[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!,
      b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Whether a box (its corners and edge midpoints) lies inside a closed outline. */
export function boxInside(b: Box, poly: readonly { x: number; y: number }[]): boolean {
  const xs = [b.x, b.x + b.w / 2, b.x + b.w],
    ys = [b.y, b.y + b.h / 2, b.y + b.h];
  for (const x of xs) for (const y of ys) if (!inPolygon({ x, y }, poly)) return false;
  return true;
}

/** A small deterministic PRNG (mulberry32), so drawn shapes look the same on every render. */
export function seeded(seed: number): () => number {
  let a = Math.floor(seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A hand-drawn-looking loop along the edge of `box`: a rounded rectangle with a gentle
 * wobble and ends that overlap a little, as a pen would. Unlike an ellipse it keeps the
 * box's corners inside, so anything laid out `LOOP_PAD` within the box stays in the loop.
 */
export function loopOutline(box: Box, seed: number, step = 18): OutlinePoint[] {
  const r = Math.max(8, Math.min(56, box.w / 4, box.h / 4));
  const sw = box.w - 2 * r,
    sh = box.h - 2 * r;
  const arc = (Math.PI / 2) * r;
  const per = 2 * sw + 2 * sh + 4 * arc;
  // Position and outward normal at distance s along the outline, from the top edge's start.
  const at = (s: number) => {
    let d = ((s % per) + per) % per;
    const corner = (cx: number, cy: number, a0: number) => {
      const a = a0 + d / r;
      return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, nx: Math.cos(a), ny: Math.sin(a) };
    };
    const { x, y } = box;
    if (d < sw) return { x: x + r + d, y, nx: 0, ny: -1 };
    d -= sw;
    if (d < arc) return corner(x + box.w - r, y + r, -Math.PI / 2);
    d -= arc;
    if (d < sh) return { x: x + box.w, y: y + r + d, nx: 1, ny: 0 };
    d -= sh;
    if (d < arc) return corner(x + box.w - r, y + box.h - r, 0);
    d -= arc;
    if (d < sw) return { x: x + box.w - r - d, y: y + box.h, nx: 0, ny: 1 };
    d -= sw;
    if (d < arc) return corner(x + r, y + box.h - r, Math.PI / 2);
    d -= arc;
    if (d < sh) return { x, y: y + box.h - r - d, nx: -1, ny: 0 };
    d -= sh;
    return corner(x + r, y + r, Math.PI);
  };
  const rnd = seeded(seed);
  const p1 = rnd() * 6.28,
    p2 = rnd() * 6.28;
  const k1 = 2 + Math.floor(rnd() * 2),
    k2 = 5 + Math.floor(rnd() * 3);
  const out: OutlinePoint[] = [];
  // The pen starts a little before the top edge and ends a little past where it began, so
  // the ends overlap neatly instead of meeting; short, so it reads as one closed line.
  const lead = Math.min(16, 0.006 * per),
    tail = Math.min(26, 0.01 * per);
  const start = -lead,
    end = per + tail;
  for (let s = start; s <= end; s += step) {
    const t = s / per;
    const drift = s < 0 ? (-s / lead) * 1.5 : s > per ? ((s - per) / tail) * 2.5 : 0;
    const o =
      3 * Math.sin(t * Math.PI * 2 * k1 + p1) + 1.6 * Math.sin(t * Math.PI * 2 * k2 + p2) + drift;
    const q = at(s);
    out.push({ x: q.x + q.nx * o, y: q.y + q.ny * o, p: 0.5 });
  }
  return out;
}

/**
 * The outline stretched just enough that `content` (padded by `pad`) sits inside it, or null
 * when it already does. It stretches at the middle: each half slides out toward the side
 * that spills and the edges between them lengthen, so corners keep their shape and the
 * sides that don't spill stay where they are.
 */
export function growOutlineToFit(
  outline: readonly { x: number; y: number }[],
  content: Box,
  pad = 16,
): { x: number; y: number }[] | null {
  const need = padBox(content, pad);
  if (outline.length < 3 || boxInside(need, outline)) return null;
  const b = unionBoxes(outline.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))!;
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2;
  // Start from the plain overflow on each side, then nudge sides whose test points are out.
  const d = {
    l: Math.max(0, b.x - need.x),
    r: Math.max(0, need.x + need.w - (b.x + b.w)),
    t: Math.max(0, b.y - need.y),
    b: Math.max(0, need.y + need.h - (b.y + b.h)),
  };
  const stretched = () =>
    outline.map((p) => ({
      x: p.x + (p.x < cx ? -d.l : d.r),
      y: p.y + (p.y < cy ? -d.t : d.b),
    }));
  let next = stretched();
  const step = Math.max(4, Math.min(b.w, b.h) / 40);
  for (let i = 0; i < 400; i++) {
    let out = false;
    for (const x of [need.x, need.x + need.w / 2, need.x + need.w])
      for (const y of [need.y, need.y + need.h / 2, need.y + need.h]) {
        if (inPolygon({ x, y }, next)) continue;
        out = true;
        // Where the point sits relative to the stretched outline's middle decides the side.
        const mx = cx + (d.r - d.l) / 2,
          my = cy + (d.b - d.t) / 2;
        if (Math.abs(x - mx) > 1) {
          if (x < mx) d.l += step;
          else d.r += step;
        }
        if (Math.abs(y - my) > 1) {
          if (y < my) d.t += step;
          else d.b += step;
        }
      }
    if (!out) break;
    next = stretched();
  }
  return next;
}

/** A child of a loop to lay out: its current box. A heading child goes first, alone. */
export interface TidyChild {
  id: string;
  box: Box;
  heading?: boolean;
}

/**
 * Lays out a loop's children without overlaps: the heading first, the rest in reading
 * order in rows no wider than the loop (or the widest child), `gap` apart. Positions are
 * relative to `origin` (where the content's top-left goes).
 */
export function tidyLayout(
  children: readonly TidyChild[],
  opts: { origin: { x: number; y: number }; maxW: number; gap?: number },
): { pos: Map<string, { x: number; y: number }>; content: Box } {
  const gap = opts.gap ?? 32;
  const head = children.find((c) => c.heading);
  const rest = children
    .filter((c) => c !== head)
    .sort((a, b) => {
      // Reading order: rows first (with some slack for things roughly on one line).
      const dy = a.box.y - b.box.y;
      return Math.abs(dy) > Math.min(a.box.h, b.box.h) / 2 ? dy : a.box.x - b.box.x;
    });
  const maxW = Math.max(opts.maxW, ...children.map((c) => c.box.w));
  const pos = new Map<string, { x: number; y: number }>();
  let top = opts.origin.y;
  let w = 0;
  if (head) {
    pos.set(head.id, { x: opts.origin.x, y: top });
    top += head.box.h + gap * 0.6;
    w = head.box.w;
  }
  const packed = packRows(
    rest.map((c) => c.box),
    { maxW, gap },
  );
  rest.forEach((c, i) =>
    pos.set(c.id, { x: opts.origin.x + packed.at[i]!.x, y: top + packed.at[i]!.y }),
  );
  w = Math.max(w, packed.w);
  const h = top - opts.origin.y + packed.h;
  return { pos, content: { x: opts.origin.x, y: opts.origin.y, w, h } };
}
