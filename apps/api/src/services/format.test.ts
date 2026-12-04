import { describe, expect, it } from "vitest";
import { formatDue, formatMinutes } from "./format.js";

const now = new Date("2026-12-04T09:00:00Z"); // Fri, Berlin 10:00

describe("formatDue", () => {
  it.each([
    ["2026-12-04T22:59:00Z", "today"],
    ["2026-12-05T16:00:00Z", "tomorrow, 17:00"],
    ["2026-12-07T22:59:00Z", "Mon 7 Dec"],
    ["2026-12-07T16:00:00Z", "Mon 7 Dec, 17:00"],
  ])("%s → %s", (iso, expected) => {
    expect(formatDue(new Date(iso), "Europe/Berlin", now)).toBe(expected);
  });
});

describe("formatMinutes", () => {
  it.each([
    [25, "25m"],
    [60, "1h"],
    [90, "1h30m"],
  ])("%i → %s", (m, s) => expect(formatMinutes(m)).toBe(s));
});
