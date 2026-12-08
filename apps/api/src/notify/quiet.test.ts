import { describe, expect, it } from "vitest";
import { inQuietHours } from "./quiet.js";

const at = (h: number, m = 0) => Date.UTC(2026, 11, 7, h, m);

describe("inQuietHours", () => {
  it("handles windows across midnight, in the user's timezone", () => {
    expect(inQuietHours("UTC", at(23, 30), "23:00", "08:00")).toBe(true);
    expect(inQuietHours("UTC", at(7, 59), "23:00:00", "08:00:00")).toBe(true);
    expect(inQuietHours("UTC", at(8, 0), "23:00", "08:00")).toBe(false);
    expect(inQuietHours("UTC", at(12), "23:00", "08:00")).toBe(false);
    // 22:30 UTC is 02:00 in Tehran (+03:30).
    expect(inQuietHours("Asia/Tehran", at(22, 30), "23:00", "08:00")).toBe(true);
  });

  it("handles same-day windows, and equal start and end as none", () => {
    expect(inQuietHours("UTC", at(13, 30), "13:00", "14:00")).toBe(true);
    expect(inQuietHours("UTC", at(14), "13:00", "14:00")).toBe(false);
    expect(inQuietHours("UTC", at(3), "00:00", "00:00")).toBe(false);
  });
});
