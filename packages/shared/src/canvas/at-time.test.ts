import { describe, expect, it } from "vitest";
import { findAtTime, stripAtTime } from "./at-time.js";
import { at } from "./day.js";

const TZ = "Europe/Berlin";
// Wednesday 2026-12-09, 10:00 in Berlin
const NOW = at(TZ, "2026-12-09", 10, 0);
const due = (line: string, now = NOW) => findAtTime(line, now, TZ)?.due ?? null;

describe("findAtTime", () => {
  it("reads clock times", () => {
    expect(due("call mom @3pm")).toBe(at(TZ, "2026-12-09", 15));
    expect(due("standup @14:30")).toBe(at(TZ, "2026-12-09", 14, 30));
    expect(due("@8am gym")).toBe(at(TZ, "2026-12-10", 8)); // passed by more than an hour → tomorrow
    expect(due("x @9:30")).toBe(at(TZ, "2026-12-09", 9, 30)); // within the hour → still today
    expect(due("x @3")).toBe(at(TZ, "2026-12-09", 15));
    expect(due("x @12am")).toBe(at(TZ, "2026-12-10", 0));
  });

  it("reads words", () => {
    expect(due("@today")).toBe(at(TZ, "2026-12-09", 17));
    expect(due("@tonight")).toBe(at(TZ, "2026-12-09", 20));
    expect(due("@tomorrow")).toBe(at(TZ, "2026-12-10", 9));
    expect(due("@tmr")).toBe(at(TZ, "2026-12-10", 9));
  });

  it("reads weekdays, with and without a time", () => {
    expect(due("@fri")).toBe(at(TZ, "2026-12-11", 9));
    expect(due("@friday")).toBe(at(TZ, "2026-12-11", 9));
    expect(due("@fri 14:30")).toBe(at(TZ, "2026-12-11", 14, 30));
    expect(due("@wed")).toBe(at(TZ, "2026-12-16", 9)); // today 9:00 already passed
    expect(due("@wed 6pm")).toBe(at(TZ, "2026-12-09", 18));
  });

  it("reads month and day, rolling into next year", () => {
    expect(due("@dec 18")).toBe(at(TZ, "2026-12-18", 9));
    expect(due("@jan 3")).toBe(at(TZ, "2027-01-03", 9));
    expect(due("@dec 1")).toBe(at(TZ, "2027-12-01", 9));
  });

  it("falls back to chrono-node, then unknown", () => {
    const next = findAtTime("plan @next-week", NOW, TZ)!;
    expect(next.kind).toBe("chrono");
    expect(next.due).toBeGreaterThan(NOW);
    const odd = findAtTime("ping @someday", NOW, TZ)!;
    expect(odd).toMatchObject({ kind: "unknown", due: null, raw: "@someday" });
  });

  it("ignores emails and words that only start like a weekday", () => {
    expect(findAtTime("mail me@example.com", NOW, TZ)).toBeNull();
    expect(findAtTime("feed @monster", NOW, TZ)?.kind).toBe("unknown");
  });

  it("strips the token for labels", () => {
    const tok = findAtTime("send invoice @3pm to Sam", NOW, TZ);
    expect(stripAtTime("send invoice @3pm to Sam", tok)).toBe("send invoice to Sam");
  });
});
