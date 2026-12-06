import { describe, expect, it } from "vitest";
import { at, DAY } from "./day.js";
import { dueToken, legacyToCanvas, type LegacyExport } from "./legacy.js";

const TZ = "Europe/Berlin";
const NOW = at(TZ, "2026-12-09", 10); // Wednesday
const iso = (t: number) => new Date(t).toISOString();

const sample: LegacyExport = {
  format: "nutstash-export",
  profile: { timezone: TZ, morningAt: "09:00:00", quietStart: "23:00:00", quietEnd: "08:00:00" },
  areas: [
    { id: 2, name: "Work", sort: 1 },
    { id: 1, name: "Inbox", sort: 0 },
    { id: 3, name: "Life", sort: 2 },
    { id: 4, name: "Old", sort: 3, archivedAt: iso(NOW) },
  ],
  projects: [
    { id: 10, areaId: 2, name: "Billing", status: "active" },
    { id: 11, areaId: 2, name: "Shipped", status: "done" },
  ],
  projectNotes: [
    { id: 1, projectId: 10, body: "older note", createdAt: iso(NOW - 3 * DAY) },
    { id: 2, projectId: 10, body: "stuck on tax rounding\nmore", createdAt: iso(NOW - DAY) },
  ],
  items: [
    {
      id: 100,
      title: "send invoice",
      status: "next",
      areaId: 2,
      projectId: 10,
      parentId: null,
      firstStep: "open the template",
      dueAt: iso(at(TZ, "2026-12-09", 14, 30)),
      createdAt: iso(NOW - 2 * DAY),
      updatedAt: iso(NOW - 2 * DAY),
      skipCount: 4,
      energy: "low",
    },
    {
      id: 101,
      title: "check rates",
      status: "inbox",
      areaId: 2,
      projectId: 10,
      parentId: 100,
      createdAt: iso(NOW),
      updatedAt: iso(NOW),
    },
    {
      id: 102,
      title: "old done",
      status: "done",
      areaId: 2,
      projectId: 10,
      parentId: null,
      createdAt: iso(NOW - 30 * DAY),
      updatedAt: iso(NOW - 30 * DAY),
      doneAt: iso(NOW - 20 * DAY),
    },
    {
      id: 103,
      title: "recent done",
      status: "done",
      areaId: 2,
      projectId: 10,
      parentId: null,
      createdAt: iso(NOW - 3 * DAY),
      updatedAt: iso(NOW - DAY),
      doneAt: iso(NOW - DAY),
    },
    {
      id: 104,
      title: "dropped",
      status: "dropped",
      areaId: 1,
      projectId: null,
      parentId: null,
      createdAt: iso(NOW),
      updatedAt: iso(NOW),
    },
    {
      id: 105,
      title: "loose thought",
      status: "inbox",
      areaId: null,
      projectId: null,
      parentId: null,
      createdAt: iso(NOW),
      updatedAt: iso(NOW),
      dueAt: iso(NOW - DAY),
    },
    {
      id: 106,
      title: "dentist",
      status: "next",
      areaId: 3,
      projectId: null,
      parentId: null,
      createdAt: iso(NOW),
      updatedAt: iso(NOW - 8 * DAY),
      dueAt: iso(at(TZ, "2026-12-11", 23, 59)),
    },
    {
      id: 107,
      title: "passport",
      status: "next",
      areaId: 3,
      projectId: null,
      parentId: null,
      createdAt: iso(NOW),
      updatedAt: iso(NOW),
      dueAt: iso(at(TZ, "2027-01-20", 9)),
    },
  ],
};

describe("dueToken", () => {
  it("writes the shortest token that means the same", () => {
    expect(dueToken(at(TZ, "2026-12-09", 14, 30), NOW, TZ)).toBe("@14:30");
    expect(dueToken(at(TZ, "2026-12-11", 14, 30), NOW, TZ)).toBe("@fri 14:30");
    expect(dueToken(at(TZ, "2026-12-11", 23, 59), NOW, TZ)).toBe("@fri");
    expect(dueToken(at(TZ, "2026-12-18", 9), NOW, TZ)).toBe("@dec 18");
    expect(dueToken(NOW - DAY, NOW, TZ)).toBe("@today");
  });
});

describe("legacyToCanvas", () => {
  const out = legacyToCanvas(sample, { now: NOW });
  const text = (id: string) =>
    out.blocks
      .find((b) => b.id === id)
      ?.lines.map((l) => l.text)
      .join("\n");

  it("puts the Inbox loop at the origin and skips archived areas and done projects", () => {
    const inbox = out.loops.find((l) => l.id === "legacy-loop-area-1")!;
    expect(inbox).toMatchObject({ x: 0, y: 0, name: "Inbox" });
    expect(out.loops.map((l) => l.name).sort()).toEqual(["Billing", "Inbox", "Life", "Work"]);
  });

  it("writes project blocks with steps, sub-tasks, dues and recent done items", () => {
    expect(text("legacy-project-items-10")).toBe(
      [
        "[ ] send invoice @14:30",
        "  → open the template",
        "  [ ] check rates",
        "[x] recent done",
      ].join("\n"),
    );
    expect(text("legacy-note-10")).toBe("left off: stuck on tax rounding");
    expect(text("legacy-project-10")).toBe("# Billing");
  });

  it("sends items without an area to the Inbox and keeps line metadata", () => {
    expect(text("legacy-area-items-1")).toBe("[ ] loose thought @today");
    const line = out.blocks.find((b) => b.id === "legacy-project-items-10")!.lines[0]!;
    expect(line).toMatchObject({
      id: "legacy-item-100",
      postpones: 4,
      legacy: { energy: "low" },
      touched: NOW - 2 * DAY,
    });
    expect(text("legacy-area-items-3")).toBe("[ ] dentist @fri\n[ ] passport @jan 20");
  });

  it("seeds memory from settings and is deterministic", () => {
    expect(out.memory).toEqual([
      "My day starts around 09:00",
      "Quiet hours 23:00–08:00: don't ping me",
    ]);
    expect(legacyToCanvas(sample, { now: NOW })).toEqual(out);
    expect(out).toMatchSnapshot();
  });
});
