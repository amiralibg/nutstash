import { describe, expect, it } from "vitest";
import { boxesOverlap, boxInside, estimateTextSize, loopOutline, type Box } from "./layout.js";
import type { LineRecord } from "./lines.js";
import {
  findSection,
  listOf,
  planAddLines,
  planMoveLines,
  sectionOf,
  sectionsOf,
  taskWithChildren,
  type DocItem,
  type SectionOp,
} from "./sections.js";

const line = (text: string, id = text): LineRecord => ({
  id,
  text,
  created: 0,
  touched: 0,
  postpones: 0,
});
const loop = (id: string, box: Box): DocItem => ({
  id,
  type: "ink",
  x: box.x,
  y: box.y,
  box,
  outline: loopOutline(box, id.length),
});
const text = (id: string, x: number, y: number, lines: LineRecord[]): DocItem => ({
  id,
  type: "text",
  x,
  y,
  lines,
  box: { x, y, ...estimateTextSize(lines) },
});

/** Applies ops to the snapshot, as the server or canvas would. */
function apply(items: DocItem[], ops: SectionOp[]): DocItem[] {
  let out = items.map((x) => ({ ...x }));
  let n = 0;
  for (const op of ops) {
    if (op.op === "delete") out = out.filter((x) => x.id !== op.id);
    else if (op.op === "create") out.push(text(`new${n++}`, op.x, op.y, op.lines));
    else if (op.op === "lines") {
      const it = out.find((x) => x.id === op.id)!;
      Object.assign(it, { lines: op.lines, box: { ...it.box, ...estimateTextSize(op.lines) } });
    } else if (op.op === "move") {
      const it = out.find((x) => x.id === op.id)!;
      it.y += op.dy;
      it.box = { ...it.box, y: it.box.y + op.dy };
      if (it.outline) it.outline = it.outline.map((p) => ({ x: p.x, y: p.y + op.dy }));
    } else {
      const it = out.find((x) => x.id === op.id)!;
      const xs = op.points.map((p) => p.x),
        ys = op.points.map((p) => p.y);
      it.outline = op.points;
      it.box = {
        x: Math.min(...xs),
        y: Math.min(...ys),
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
      };
    }
  }
  return out;
}

// The owner's canvas: Inbox, and Work holding Landing page and Wesend.
const canvas = (): DocItem[] => [
  loop("inbox", { x: 0, y: 0, w: 560, h: 300 }),
  text("inbox-h", 40, 40, [line("# Inbox")]),
  text("inbox-list", 40, 110, [
    line("[ ] call the dentist @tomorrow", "d"),
    line("[ ] reply to Sara", "s"),
  ]),
  loop("work", { x: 800, y: 0, w: 900, h: 520 }),
  text("work-h", 840, 40, [line("# Work")]),
  text("work-list", 840, 110, [line("[ ] standup @fri", "st")]),
  loop("landing", { x: 840, y: 180, w: 420, h: 260 }),
  text("landing-h", 880, 220, [line("# Landing page")]),
  text("landing-list", 880, 280, [
    line("[ ] fix templates", "f"),
    line("  → list the sections", "f1"),
  ]),
  loop("wesend", { x: 1300, y: 180, w: 360, h: 200 }),
  text("wesend-h", 1340, 220, [line("# Wesend")]),
];

describe("sections", () => {
  it("names loops by their own heading and nests projects in areas", () => {
    const s = sectionsOf(canvas());
    expect(s.map((x) => x.path.join(" › "))).toEqual([
      "Work",
      "Inbox",
      "Work › Landing page",
      "Work › Wesend",
    ]);
    const items = canvas();
    expect(sectionOf(items, s, "landing-list")?.name).toBe("Landing page");
    expect(
      listOf(
        items,
        s,
        s.find((x) => x.name === "Work")!,
      )?.id,
    ).toBe("work-list");
    // A section with only a heading has no list yet.
    expect(
      listOf(
        items,
        s,
        s.find((x) => x.name === "Wesend")!,
      ),
    ).toBeNull();
  });

  it("finds a section by what was typed", () => {
    const s = sectionsOf(canvas());
    expect(findSection(s, "work")?.name).toBe("Work");
    expect(findSection(s, "landin")?.name).toBe("Landing page");
    expect(findSection(s, "landin", findSection(s, "work"))?.name).toBe("Landing page");
    expect(findSection(s, "landin", findSection(s, "inbox"))).toBeNull();
    expect(findSection(s, "nothing")).toBeNull();
  });

  it("adds a task on top of a section's list, moving what's below and growing the loops", () => {
    const items = canvas();
    const longTask = line("[ ] " + "a long task that wraps onto more lines ".repeat(4), "new");
    const out = apply(items, planAddLines(items, "work", [longTask], { top: true }));
    const list = out.find((x) => x.id === "work-list")!;
    expect(list.lines!.map((l) => l.id)).toEqual(["new", "st"]);
    // The Landing page loop and its contents moved down together, still inside Work.
    const landing = out.find((x) => x.id === "landing")!;
    expect(landing.y).toBeGreaterThan(180);
    const work = out.find((x) => x.id === "work")!;
    for (const id of ["work-list", "landing", "landing-list", "wesend"])
      expect(boxInside(out.find((x) => x.id === id)!.box, work.outline!), id).toBe(true);
    expect(boxesOverlap(list.box, landing.box)).toBe(false);
  });

  it("starts a list under the heading of a section that has none", () => {
    const items = canvas();
    const out = apply(items, planAddLines(items, "wesend", [line("[ ] research content", "r")]));
    const made = out.find((x) => x.id === "new0")!;
    expect(made.lines!.map((l) => l.text)).toEqual(["[ ] research content"]);
    expect(made.y).toBeGreaterThan(220);
    expect(boxInside(made.box, out.find((x) => x.id === "wesend")!.outline!)).toBe(true);
  });

  it("moves a task with its steps to another section, keeping ids", () => {
    const items = canvas();
    const ids = taskWithChildren(items.find((x) => x.id === "landing-list")!.lines!, "f");
    expect(ids).toEqual(["f", "f1"]);
    const out = apply(items, planMoveLines(items, "landing-list", ids, "inbox"));
    // The block it left was emptied, so it went; the Inbox list has it on top.
    expect(out.find((x) => x.id === "landing-list")).toBeUndefined();
    expect(out.find((x) => x.id === "inbox-list")!.lines!.map((l) => l.id)).toEqual([
      "f",
      "f1",
      "d",
      "s",
    ]);
  });
});
