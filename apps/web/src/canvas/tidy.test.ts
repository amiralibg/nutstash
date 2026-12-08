import { createEditor, type Editor } from "@wisp/canvas-core";
import { boxesOverlap, boxInside, type Box } from "@wisp/shared";
import { describe, expect, it } from "vitest";
import { isLoop, loopItem, loopOutline } from "./loops.js";
import { boxOf, tidyAll, tidyLoop } from "./tidy.js";
import { textType, type TextData } from "./types/text.js";

const make = () => createEditor({ types: [textType] });
const texts = (ed: Editor) => ed.store.all().filter((it) => it.type === "text");
const innermost = (ed: Editor, b: Box) =>
  ed.store
    .all()
    .filter(isLoop)
    .filter((l) => boxInside({ x: b.x, y: b.y, w: 1, h: 1 }, loopOutline(l)))
    .sort((a, c) => a.w * a.h - c.w * c.h)[0];

function checkLayout(ed: Editor) {
  const blocks = texts(ed).map((it) => ({ it, box: boxOf(ed, it.id)! }));
  for (const { it, box } of blocks) {
    const home = innermost(ed, box);
    expect(home, it.id).toBeTruthy();
    expect(
      boxInside(box, loopOutline(home!)),
      `${(it.data as unknown as TextData).lines[0]?.text}`,
    ).toBe(true);
  }
  for (const a of blocks)
    for (const b of blocks)
      if (a !== b) expect(boxesOverlap(a.box, b.box), `${a.it.id} / ${b.it.id}`).toBe(false);
}

describe("tidy", () => {
  it("tidy all puts spilled text back into its loop by import id", () => {
    const ed = make();
    const t = 0;
    const line = (text: string) => ({ id: text, text, created: t, touched: t, postpones: 0 });
    ed.createItems([
      { id: "legacy-loop-area-2", ...loopItem(0, 0, 900, 400, 275, 1, t) },
      { id: "legacy-loop-project-7", ...loopItem(60, 120, 200, 80, 150, 2, t) },
      { id: "legacy-area-2", type: "text", x: 40, y: 30, data: { lines: [line("# Work")] } },
      {
        id: "legacy-project-7",
        type: "text",
        x: 70,
        y: 130,
        scale: 0.8,
        data: { lines: [line("# Landin")] },
      },
      {
        id: "legacy-project-items-7",
        type: "text",
        x: 300,
        y: 160,
        data: { lines: [line("[ ] need to test and fix landing page templates.")] },
      },
    ]);
    tidyAll(ed);
    checkLayout(ed);
    const items = boxOf(ed, "legacy-project-items-7")!;
    expect(innermost(ed, items)?.id).toBe("legacy-loop-project-7");
  });

  /** An area with two projects, both drawn far bigger than what's in them. */
  function areaWithProjects() {
    const ed = make();
    const line = (text: string) => ({ id: text, text, created: 0, touched: 0, postpones: 0 });
    ed.createItems([
      { id: "work", ...loopItem(0, 0, 500, 700, 275, 1, 0) },
      { id: "landing", ...loopItem(30, 60, 440, 280, 150, 2, 0) },
      { id: "wesend", ...loopItem(30, 380, 440, 220, 20, 3, 0) },
      { id: "h-work", type: "text", x: 20, y: 20, data: { lines: [line("# Work")] } },
      { id: "h-land", type: "text", x: 50, y: 80, data: { lines: [line("# Landing page")] } },
      { id: "h-wes", type: "text", x: 50, y: 400, data: { lines: [line("# Wesend")] } },
    ]);
    const boxes = () =>
      Object.fromEntries(["work", "landing", "wesend"].map((id) => [id, ed.store.bounds(id)!]));
    return { ed, boxes };
  }

  it("tidying again changes nothing, and loops end up snug instead of growing", () => {
    const { ed, boxes } = areaWithProjects();
    const before = boxes();
    tidyAll(ed);
    const once = boxes();
    for (let i = 0; i < 4; i++) tidyAll(ed);
    expect(boxes()).toEqual(once);
    for (const id of ["work", "landing", "wesend"]) {
      expect(once[id]!.w, id).toBeLessThanOrEqual(before[id]!.w);
      expect(once[id]!.h, id).toBeLessThanOrEqual(before[id]!.h);
    }
    checkLayout(ed);
  });

  it("tidying a project never moves the area around it", () => {
    const { ed, boxes } = areaWithProjects();
    tidyAll(ed);
    const work = boxes().work;
    for (let i = 0; i < 3; i++) tidyLoop(ed, "landing");
    expect(boxes().work).toEqual(work);
  });
});
