import { describe, expect, it } from "vitest";
import { formatDue, formatMinutes } from "./format.js";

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
