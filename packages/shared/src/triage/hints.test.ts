import { describe, expect, it } from "vitest";
import { parseHints } from "./hints.js";

// Friday 4 Dec 2026, 10:00 in Berlin (UTC+1).
const now = new Date("2026-12-04T09:00:00Z");
const parse = (text: string, timezone = "Europe/Berlin") => parseHints(text, { now, timezone });

describe("parseHints", () => {
  it("leaves plain text alone", () => {
    expect(parse("buy oat milk")).toEqual({ title: "buy oat milk", areaTags: [], projectTags: [] });
  });

  it("reads every hint and strips it from the title", () => {
    const hints = parse("fix flaky test #work +billing ~30m !low");
    expect(hints).toMatchObject({
      title: "fix flaky test",
      areaTags: ["work"],
      projectTags: ["billing"],
      estimateMin: 30,
      energy: "low",
    });
  });

  it.each([
    ["~45m", 45],
    ["~2h", 120],
    ["~1h30m", 90],
    ["~20min", 20],
  ])("parses estimate %s", (hint, minutes) => {
    expect(parse(`task ${hint}`).estimateMin).toBe(minutes);
  });

  it("does not treat # inside words or URLs as a tag", () => {
    expect(parse("read https://x.dev/page#intro and C#").areaTags).toEqual([]);
  });

  it("reads a soft date and removes it", () => {
    const hints = parse("call mom tomorrow");
    expect(hints.title).toBe("call mom");
    expect(hints.dueKind).toBe("soft");
    // No time given: end of Saturday in Berlin.
    expect(hints.dueAt?.toISOString()).toBe("2026-12-05T22:59:00.000Z");
  });

  it("treats 'by …' as a deadline and keeps the time", () => {
    const hints = parse("send invoice by monday 5pm");
    expect(hints).toMatchObject({ title: "send invoice", dueKind: "deadline" });
    expect(hints.dueAt?.toISOString()).toBe("2026-12-07T16:00:00.000Z");
  });

  it("!due makes any date a deadline", () => {
    expect(parse("renew passport next friday !due").dueKind).toBe("deadline");
  });

  it("uses the user's timezone", () => {
    expect(parse("standup tomorrow at 9am", "America/New_York").dueAt?.toISOString()).toBe(
      "2026-12-05T14:00:00.000Z",
    );
  });

  it("removes joining words left behind by the date", () => {
    expect(parse("groceries for the weekend").title).toBe("groceries");
    expect(parse("plan the trip for this friday").title).toBe("plan the trip");
  });

  it("ignores weak matches", () => {
    expect(parse("I may go").dueAt).toBeUndefined();
    expect(parse("buy 5 apples").dueAt).toBeUndefined();
  });
});
