import { describe, expect, it } from "vitest";
import { formatDue, formatMinutes, fromZonedInput, toZonedInput } from "./format.js";

const now = new Date("2026-12-04T09:00:00Z");

describe("formatDue", () => {
  it.each([
    ["2026-12-04T22:59:00Z", "today"],
    ["2026-12-05T16:00:00Z", "tomorrow, 17:00"],
    ["2026-12-07T22:59:00Z", "Mon 7 Dec"],
  ])("%s → %s (Berlin)", (iso, expected) => {
    expect(formatDue(iso, "Europe/Berlin", now)).toBe(expected);
  });
});

describe("formatMinutes", () => {
  it("reads like the bot", () => {
    expect([25, 60, 90].map(formatMinutes)).toEqual(["25m", "1h", "1h30m"]);
  });
});

describe("zoned datetime inputs", () => {
  it("round-trips through the user's timezone, not the browser's", () => {
    expect(toZonedInput("2026-12-10T08:00:00.000Z", "Asia/Tehran")).toBe("2026-12-10T11:30");
    expect(fromZonedInput("2026-12-10T11:30", "Asia/Tehran")).toBe("2026-12-10T08:00:00.000Z");
    expect(fromZonedInput("2026-07-01T09:00", "Europe/Berlin")).toBe("2026-07-01T07:00:00.000Z");
    expect(fromZonedInput("2026-12-01T09:00", "Europe/Berlin")).toBe("2026-12-01T08:00:00.000Z");
  });
});
