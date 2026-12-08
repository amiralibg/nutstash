import { createEditor, type Editor } from "@wisp/canvas-core";
import { boxesOverlap, boxInside, type Box } from "@wisp/shared";
import { describe, expect, it } from "vitest";
import { addExamples, hasExamples, removeExamples } from "./examples.js";
import { isLoop, loopItem, loopName, loopOutline } from "./loops.js";
import { boxOf, tidyAll } from "./tidy.js";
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

describe("examples", () => {
  it("fill an empty canvas with named loops, every block inside its loop, none overlapping", () => {
    const ed = make();
    const n = addExamples(ed);
    expect(n).toBeGreaterThan(15);
    expect(hasExamples(ed)).toBe(true);
    const names = ed.store
      .all()
      .filter(isLoop)
      .map((l) => loopName(ed, l));
    expect(names).toEqual(
      expect.arrayContaining([
        "Inbox",
        "Work",
        "Landing page",
        "Wesend",
        "Life",
        "Health",
        "Admin",
      ]),
    );
    checkLayout(ed);
    // Area loops don't overlap each other.
    const areas = ed.store
      .all()
      .filter(isLoop)
      .filter((l) => ["Inbox", "Work", "Life", "Health", "Admin"].includes(loopName(ed, l) ?? ""));
    for (const a of areas)
      for (const b of areas)
        if (a !== b)
          expect(boxesOverlap(ed.store.bounds(a.id)!, ed.store.bounds(b.id)!)).toBe(false);
  });

  it("go into loops that already exist by name, and come out again", () => {
    const ed = make();
    const t = 0;
    const loop = loopItem(0, 0, 700, 300, 230, 1, t);
    ed.createItems([
      loop,
      {
        type: "text",
        x: 40,
        y: 40,
        data: { lines: [{ id: "h", text: "# Work", created: t, touched: t, postpones: 0 }] },
      },
    ]);
    addExamples(ed);
    const work = ed.store
      .all()
      .filter(isLoop)
      .filter((l) => loopName(ed, l) === "Work");
    expect(work).toHaveLength(1);
    checkLayout(ed);
    removeExamples(ed);
    expect(hasExamples(ed)).toBe(false);
    expect(
      texts(ed).map((it) => (it.data as unknown as TextData).lines.map((l) => l.text).join("/")),
    ).toEqual(["# Work"]);
  });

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
});

describe("removing examples", () => {
  it("keeps lines that arrived in an example block, and the loop around them", () => {
    const ed = make();
    addExamples(ed);
    const inboxList = texts(ed).find((it) =>
      (it.data as unknown as TextData).lines.some((l) => l.text.includes("dentist")),
    )!;
    const lines = (inboxList.data as unknown as TextData).lines;
    ed.store.update<TextData>(inboxList.id, {
      data: {
        lines: [
          { id: "mine", text: "[ ] from Telegram", created: 0, touched: 0, postpones: 0 },
          ...lines,
        ],
      },
    });
    removeExamples(ed);
    expect(hasExamples(ed)).toBe(false);
    const left = texts(ed).map((it) => (it.data as unknown as TextData).lines.map((l) => l.text));
    expect(left).toEqual(expect.arrayContaining([["[ ] from Telegram"], ["# Inbox"]]));
    expect(left).toHaveLength(2);
    // Its loop stays, still named Inbox; the rest are gone.
    const loops = ed.store.all().filter(isLoop);
    expect(loops).toHaveLength(1);
    expect(loopName(ed, loops[0]!)).toBe("Inbox");
  });
});
