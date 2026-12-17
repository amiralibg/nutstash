import { describe, expect, it } from "vitest";
import { ago, buildBrief, notesFor, territoryCheck, type BriefBlock } from "./brief.js";
import { at, DAY, HOUR, MINUTE } from "./day.js";
import type { LineRecord } from "./lines.js";

const TZ = "UTC";
const NOW = at(TZ, "2026-12-09", 10);
const line = (id: string, text: string, over: Partial<LineRecord> = {}): LineRecord => ({
  id,
  text,
  created: NOW - DAY,
  touched: NOW,
  ...over,
});
const block = (
  id: string,
  lines: LineRecord[],
  touched = NOW,
  loop: string | null = null,
): BriefBlock => ({ id, lines, touched, loop });
const input = (blocks: BriefBlock[], over = {}) => ({
  now: NOW,
  timeZone: TZ,
  blocks,
  timers: [],
  memory: [],
  oneThing: null,
  lastVisit: null,
  sessionStart: NOW,
  changedSince: 0,
  ...over,
});

describe("buildBrief", () => {
  it("greets by the hour and says what changed", () => {
    const b = buildBrief(input([], { lastVisit: NOW - 2 * DAY, changedSince: 3 }));
    expect(b.greeting).toBe("morning.");
    expect(b.sub).toBe("Last here 2 days ago · 3 things changed since");
    expect(b.calm).toBe(true);
  });

  it("sorts due lines into Now and Later, skips done, snoozed and long-past ones", () => {
    const b = buildBrief(
      input([
        block(
          "a",
          [
            line("1", "[ ] send invoice @9am", { due: NOW - HOUR, postpones: 2 }),
            line("2", "[x] done thing @9am", { due: NOW - HOUR }),
            line("3", "[ ] snoozed @9am", { due: NOW - HOUR, snoozeUntil: NOW + HOUR }),
            line("4", "[ ] ancient @mon", { due: NOW - 5 * DAY }),
            line("5", "call mom @3pm", { due: NOW + 5 * HOUR }),
            line("6", "[ ] next week @dec 20", { due: NOW + 10 * DAY }),
          ],
          NOW,
          "Work",
        ),
      ]),
    );
    expect(b.now).toEqual([
      {
        itemId: "a",
        lineId: "1",
        label: "send invoice",
        loop: "Work",
        due: NOW - HOUR,
        isTask: true,
        moved: 2,
      },
    ]);
    expect(b.later.map((r) => r.lineId)).toEqual(["5"]);
    expect(b.later[0]!.isTask).toBe(false);
  });

  it("lists faded blocks with open tasks as Going quiet, oldest first, never the one thing", () => {
    const b = buildBrief(
      input(
        [
          block("old", [line("1", "[ ] renew passport")], NOW - 6 * DAY),
          block("older", [line("2", "[ ] book dentist")], NOW - 8 * DAY),
          block("fresh", [line("3", "[ ] new")], NOW),
          block("notes", [line("4", "just a thought")], NOW - 8 * DAY),
          block("one", [line("5", "[ ] the big one")], NOW - 8 * DAY),
        ],
        { oneThing: { itemId: "one", label: "the big one" } },
      ),
    );
    expect(b.quiet.map((r) => r.itemId)).toEqual(["older", "old"]);
    expect(b.quiet[0]!.label).toBe("book dentist");
  });

  it("speaks from memory: sharp hours, breaks, a running timer", () => {
    const b = buildBrief(
      input([], {
        memory: ["I work best before noon", "nudge me to drink water"],
        sessionStart: NOW - 50 * MINUTE,
        timers: [{ id: "t", label: "Focus block", end: NOW + 12 * MINUTE }],
      }),
    );
    expect(b.says).toEqual([
      "Focus block running, 12 min left",
      "Your sharp hours: do the hard thing first.",
      "50 min in. Water? Stand up?",
    ]);
  });

  it("surfaces upcoming (12h-7d), Inbox items, and done-today counts", () => {
    const b = buildBrief(
      input([
        block(
          "inb",
          [
            line("1", "# Inbox"),
            line("2", "[ ] sort receipts"),
            line("3", "[ ] urgent @9am", { due: NOW - HOUR }),
            line("4", "[x] sent email", { doneAt: NOW - 2 * HOUR }),
          ],
          NOW,
          "Inbox",
        ),
        block("inb-note", [line("5", "idea for weekend trip")], NOW, "Inbox"),
        block(
          "wrk",
          [
            line("6", "[ ] ship beta @fri", { due: NOW + 2 * DAY }),
            line("7", "[ ] far out @dec 25", { due: NOW + 16 * DAY }),
            line("8", "[x] yesterday win", { doneAt: NOW - 2 * DAY }),
          ],
          NOW,
          "Work",
        ),
      ]),
    );
    expect(b.now.map((r) => r.lineId)).toEqual(["3"]);
    expect(b.upcoming.map((r) => r.lineId)).toEqual(["6"]);
    expect(b.inbox.map((r) => r.lineId)).toEqual(["2", "5"]);
    expect(b.doneToday).toBe(1);
    expect(b.doneCount).toBe(2);
  });
});

describe("notesFor", () => {
  it("shows due over soon, and quiet for faded open tasks", () => {
    const b = block(
      "a",
      [
        line("1", "[ ] pay @9am", { due: NOW - 10 * MINUTE }),
        line("2", "x @11am", { due: NOW + HOUR }),
      ],
      NOW - 6 * DAY,
    );
    expect(notesFor(b, NOW, { isOneThing: false })).toEqual([
      { kind: "due", lineId: "1", isTask: true },
      { kind: "quiet", quietFor: 6 * DAY },
    ]);
    expect(
      notesFor(block("b", [line("2", "x @11am", { due: NOW + HOUR })]), NOW, { isOneThing: false }),
    ).toEqual([{ kind: "soon", lineId: "2", inMs: HOUR }]);
  });
});

describe("territoryCheck", () => {
  const loops = [
    { id: "a", created: NOW - 9 * DAY, name: "Work", asked: false },
    { id: "b", created: NOW - 20 * DAY, name: "Life", asked: false },
    { id: "c", created: NOW - 5 * MINUTE, name: "Side thing", asked: false },
  ];
  it("asks what you're putting down when memory says to", () => {
    expect(
      territoryCheck(loops, ["if I start a new project, ask me what I'm dropping"], NOW),
    ).toEqual({ loopId: "c", count: 3, name: "Side thing" });
    expect(territoryCheck(loops, [], NOW)).toBeNull();
    expect(territoryCheck(loops.slice(0, 2), ["new project"], NOW)).toBeNull();
  });
});

describe("ago", () => {
  it("reads naturally", () => {
    expect(ago(30_000)).toBe("1 min");
    expect(ago(3 * HOUR)).toBe("3h");
    expect(ago(DAY)).toBe("1 day");
    expect(ago(5 * DAY)).toBe("5 days");
  });
});
