import { describe, expect, it } from "vitest";
import {
  boxInside,
  estimateTextSize,
  growOutlineToFit,
  inPolygon,
  LOOP_PAD,
  loopOutline,
  packRows,
  TEXT_METRICS,
  tidyLayout,
  boxesOverlap,
} from "./layout.js";

describe("estimateTextSize", () => {
  it("counts one row per short line and wraps long ones", () => {
    const one = estimateTextSize([{ text: "[ ] call mom" }]);
    expect(one.h).toBe(TEXT_METRICS.lineH);
    const long = estimateTextSize([{ text: "word ".repeat(40) }]);
    expect(long.w).toBe(TEXT_METRICS.maxW);
    expect(long.h).toBeGreaterThanOrEqual(TEXT_METRICS.lineH * 4);
  });

  it("makes headings taller and scales", () => {
    const h = estimateTextSize([{ text: "# Work" }]);
    expect(h.h).toBeGreaterThan(TEXT_METRICS.lineH);
    const half = estimateTextSize([{ text: "# Work" }], 0.5);
    expect(half.h).toBeLessThanOrEqual(Math.ceil(h.h / 2) + 1);
  });
});

describe("packRows", () => {
  it("fills rows up to the width, then wraps, without overlaps", () => {
    const sizes = [100, 200, 150, 300, 80].map((w, i) => ({ w, h: 50 + i * 10 }));
    const p = packRows(sizes, { maxW: 400, gap: 20 });
    expect(p.at[0]).toEqual({ x: 0, y: 0 });
    expect(p.at[1]).toEqual({ x: 120, y: 0 });
    expect(p.at[2]!.x).toBe(0); // 120 + 200 + 20 + 150 > 400
    const boxes = sizes.map((s, i) => ({ ...p.at[i]!, ...s }));
    for (const a of boxes)
      for (const b of boxes) if (a !== b) expect(boxesOverlap(a, b)).toBe(false);
    expect(p.w).toBeLessThanOrEqual(400);
  });
});

describe("loopOutline", () => {
  const box = { x: 100, y: 50, w: 600, h: 300 };

  it("keeps the padded content box, corners included, inside the loop", () => {
    for (const seed of [1, 2, 3, 17, 99]) {
      const o = loopOutline(box, seed);
      const content = {
        x: box.x + LOOP_PAD,
        y: box.y + LOOP_PAD,
        w: box.w - 2 * LOOP_PAD,
        h: box.h - 2 * LOOP_PAD,
      };
      expect(boxInside(content, o)).toBe(true);
      expect(inPolygon({ x: box.x - 20, y: box.y - 20 }, o)).toBe(false);
    }
  });

  it("is the same for the same seed and differs between seeds", () => {
    expect(loopOutline(box, 4)).toEqual(loopOutline(box, 4));
    expect(loopOutline(box, 4)).not.toEqual(loopOutline(box, 5));
  });
});

describe("growOutlineToFit", () => {
  const o = loopOutline({ x: 0, y: 0, w: 400, h: 300 }, 1);

  it("returns null when the content already fits", () => {
    expect(growOutlineToFit(o, { x: 60, y: 60, w: 100, h: 50 })).toBeNull();
  });

  it("grows toward the spill and keeps the far side (nearly) in place", () => {
    const content = { x: 60, y: 60, w: 500, h: 400 };
    const grown = growOutlineToFit(o, content)!;
    expect(boxInside({ x: 44, y: 44, w: 532, h: 432 }, grown)).toBe(true);
    const ext = (pts: { x: number; y: number }[]) => ({
      x0: Math.min(...pts.map((p) => p.x)),
      x1: Math.max(...pts.map((p) => p.x)),
      y1: Math.max(...pts.map((p) => p.y)),
    });
    expect(ext(grown).x0).toBeGreaterThan(ext(o).x0 - 16);
    expect(ext(grown).x1).toBeGreaterThan(ext(o).x1 + 150);
    expect(ext(grown).y1).toBeGreaterThan(ext(o).y1 + 150);
    // Stretching, not scaling: a loop twice as tall is not twice as wide.
    expect(ext(grown).x1 - ext(grown).x0).toBeLessThan(700);
  });

  it("handles a tall pile without running away", () => {
    const pile = { x: 60, y: 60, w: 300, h: 5000 };
    const grown = growOutlineToFit(o, pile)!;
    expect(boxInside(pile, grown)).toBe(true);
    expect(Math.max(...grown.map((p) => p.y))).toBeLessThan(5200);
  });
});

describe("tidyLayout", () => {
  it("puts the heading first and the rest in rows without overlaps", () => {
    const kids = [
      { id: "b", box: { x: 50, y: 300, w: 300, h: 80 } },
      { id: "h", box: { x: 400, y: 200, w: 200, h: 50 }, heading: true },
      { id: "a", box: { x: 10, y: 100, w: 300, h: 120 } },
      { id: "c", box: { x: 40, y: 310, w: 260, h: 60 } },
    ];
    const { pos, content } = tidyLayout(kids, { origin: { x: 0, y: 0 }, maxW: 650, gap: 30 });
    expect(pos.get("h")).toEqual({ x: 0, y: 0 });
    const placed = kids.map((k) => ({ ...k.box, ...pos.get(k.id)! }));
    for (const a of placed)
      for (const b of placed) if (a !== b) expect(boxesOverlap(a, b)).toBe(false);
    // Reading order: a (top) first, then c and b (one row, c further left); b wraps.
    expect(pos.get("a")!.x).toBe(0);
    expect(pos.get("c")!.x).toBeGreaterThan(0);
    expect(pos.get("b")!.y).toBeGreaterThan(pos.get("a")!.y);
    expect(content.w).toBeLessThanOrEqual(650);
    for (const p of placed) expect(p.y + p.h).toBeLessThanOrEqual(content.y + content.h);
  });
});
