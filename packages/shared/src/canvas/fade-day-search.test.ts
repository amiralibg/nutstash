import { describe, expect, it } from "vitest";
import { at, DAY, dayKey, sameDay } from "./day.js";
import { blockTouched, fadeAmount, lineStaleness } from "./fade.js";
import { searchLines } from "./search.js";

describe("fade", () => {
  it("starts at 2 days and is full at 7", () => {
    expect(fadeAmount(0, 1 * DAY)).toBe(0);
    expect(fadeAmount(0, 2 * DAY)).toBe(0);
    expect(fadeAmount(0, 4.5 * DAY)).toBeCloseTo(0.5);
    expect(fadeAmount(0, 9 * DAY)).toBe(1);
  });

  it("a block fades by its latest touch; stale open tasks fade on their own", () => {
    const lines = [
      { id: "a", text: "[ ] old", created: 0, touched: 0 },
      { id: "b", text: "fresh note", created: 0, touched: 6 * DAY },
      { id: "c", text: "[x] old done", created: 0, touched: 0 },
    ];
    expect(blockTouched(lines)).toBe(6 * DAY);
    expect(lineStaleness(lines[0]!, 7 * DAY)).toBe(1);
    expect(lineStaleness(lines[2]!, 7 * DAY)).toBe(0);
  });
});

describe("4am days", () => {
  const TZ = "America/New_York";
  it("counts 1am as the previous day", () => {
    expect(dayKey(TZ, at(TZ, "2026-12-10", 1))).toBe("2026-12-09");
    expect(dayKey(TZ, at(TZ, "2026-12-10", 5))).toBe("2026-12-10");
    expect(sameDay(TZ, at(TZ, "2026-12-09", 22), at(TZ, "2026-12-10", 3, 59))).toBe(true);
    expect(sameDay(TZ, at(TZ, "2026-12-09", 22), at(TZ, "2026-12-10", 4))).toBe(false);
  });
});

describe("searchLines", () => {
  const entries = [
    { itemId: "1", lineId: "a", text: "[ ] send invoice to client", archived: false },
    { itemId: "2", lineId: "b", text: "invoices are boring", archived: false },
    { itemId: "3", lineId: "c", text: "Send the Café invoice", archived: true },
    { itemId: "4", lineId: "d", text: "groceries", archived: false },
  ];
  it("needs every word, folds case and accents, ranks live lines first", () => {
    const hits = searchLines(entries, "send invoice");
    expect(hits.map((h) => h.itemId)).toEqual(["1", "3"]);
    expect(searchLines(entries, "cafe")[0]!.itemId).toBe("3");
    expect(searchLines(entries, "")).toEqual([]);
    expect(hits[0]!.ranges[0]).toEqual([4, 8]);
  });
});
