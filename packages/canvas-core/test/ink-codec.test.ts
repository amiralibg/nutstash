import { describe, expect, it } from "vitest";
import {
  decodePoints,
  encodePoints,
  pointsBounds,
  simplify,
  type InkPoint,
} from "../src/ink-codec.js";

const wave = (n: number): InkPoint[] =>
  Array.from({ length: n }, (_, i) => ({
    x: i * 1.7,
    y: Math.sin(i / 8) * 40,
    p: 0.3 + (i % 10) / 20,
  }));

describe("ink codec", () => {
  it("round-trips points to a tenth of a pixel, pressure to 1/255", () => {
    const pts = wave(300);
    const origin = pointsBounds(pts);
    const { points, pressure } = decodePoints(encodePoints(pts, origin, true));
    expect(pressure).toBe(true);
    expect(points).toHaveLength(300);
    points.forEach((p, i) => {
      const src = pts[i]!;
      expect(Math.abs(p.x + origin.x - src.x)).toBeLessThanOrEqual(0.05 + 1e-9);
      expect(Math.abs(p.y + origin.y - src.y)).toBeLessThanOrEqual(0.05 + 1e-9);
      expect(Math.abs(p.p - src.p)).toBeLessThanOrEqual(1 / 255);
    });
  });

  it("uses a few bytes per point", () => {
    const pts = simplify(wave(1000), 0.6);
    const bytes = encodePoints(pts, { x: 0, y: -40 }, false).length;
    expect(bytes / pts.length).toBeLessThan(5);
  });

  it("handles negative deltas and empty input", () => {
    const pts: InkPoint[] = [
      { x: 100, y: 100, p: 0.5 },
      { x: -50.25, y: 3000.5, p: 0.5 },
    ];
    const back = decodePoints(encodePoints(pts, { x: 0, y: 0 }, false)).points;
    expect(back[1]!.x).toBeCloseTo(-50.2, 1);
    expect(back[1]!.y).toBeCloseTo(3000.5, 1);
    expect(decodePoints(new Uint8Array()).points).toEqual([]);
  });

  it("simplify keeps the ends and drops collinear points", () => {
    const line: InkPoint[] = Array.from({ length: 50 }, (_, i) => ({ x: i, y: 0, p: 0.5 }));
    const s = simplify(line, 0.5);
    expect(s).toEqual([line[0], line[49]]);
    expect(simplify(wave(400), 0.6).length).toBeLessThan(400);
  });
});
