import { describe, expect, it } from "vitest";
import { keyBetween, keysBetween } from "../src/fractional-index.js";

describe("keyBetween", () => {
  it("starts at a0 and orders around existing keys", () => {
    const a = keyBetween(null, null);
    expect(a).toBe("a0");
    const b = keyBetween(a, null);
    const c = keyBetween(null, a);
    const m = keyBetween(a, b);
    expect([c, a, m, b].slice().sort()).toEqual([c, a, m, b]);
  });

  it("keeps fitting keys between neighbours", () => {
    let lo = "a0",
      hi = "a1";
    for (let i = 0; i < 200; i++) {
      const k = keyBetween(lo, hi);
      expect(k > lo && k < hi).toBe(true);
      if (i % 2) lo = k;
      else hi = k;
    }
  });

  it("generates n ordered keys", () => {
    for (const [a, b] of [
      [null, null],
      ["a0", null],
      [null, "a0"],
      ["a0", "a5"],
    ] as const) {
      const keys = keysBetween(a, b, 25);
      expect(keys).toHaveLength(25);
      expect(keys.slice().sort()).toEqual(keys);
      if (a) expect(keys[0]! > a).toBe(true);
      if (b) expect(keys[24]! < b).toBe(true);
    }
  });

  it("rejects inverted bounds", () => {
    expect(() => keyBetween("a1", "a0")).toThrow();
  });
});
