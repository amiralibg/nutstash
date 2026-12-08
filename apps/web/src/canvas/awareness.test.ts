import { createEditor, type Box, type Editor } from "@wisp/canvas-core";
import { boxesOverlap, boxInside, planAddLines } from "@wisp/shared";
import * as Y from "yjs";
import { describe, expect, it } from "vitest";
import { AWARE_GAP, wispAwareness } from "./awareness.js";
import { loopItem, loopOutline } from "./loops.js";
import { applyOps, canvasItems } from "./sections.js";
import { textType } from "./types/text.js";

const line = (text: string) => ({ id: text, text, created: 0, touched: 0, postpones: 0 });

const IDS = {
  work: "work",
  wesend: "wesend",
  landing: "landing",
  wesendText: "wesend-text",
  landingText: "landing-text",
  personal: "personal",
} as const;

function workBoard(doc = new Y.Doc()): { ed: Editor; ids: typeof IDS } {
  const ed = createEditor({ doc, types: [textType], plugins: [wispAwareness(() => false)] });
  const ids = IDS;
  ed.store.transact(() => {
    ed.store.create({ id: ids.work, ...loopItem(0, 0, 700, 640, 200, 1, 0) });
    ed.store.create({ id: ids.wesend, ...loopItem(40, 80, 460, 220, 150, 2, 0) });
    ed.store.create({ id: ids.landing, ...loopItem(40, 340, 460, 220, 100, 3, 0) });
    ed.store.create({ id: ids.personal, ...loopItem(0, 700, 700, 300, 60, 4, 0) });
    for (const [id, x, y, text] of [
      [ids.wesendText, 80, 120, "# Wesend"],
      [ids.landingText, 80, 380, "# Landing page"],
    ] as const)
      ed.store.create({ id, type: "text", x, y, data: { lines: [line(text)] } });
  });
  // As the canvas would measure them.
  ed.store.setMeasured(ids.wesendText, { w: 300, h: 120 });
  ed.store.setMeasured(ids.landingText, { w: 300, h: 120 });
  ed.history.clear();
  return { ed, ids };
}

const outlineBox = (ed: Editor, id: string): Box => {
  const pts = loopOutline(ed.store.get(id)!);
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
};

describe("wisp awareness", () => {
  it("Wesend grows: Landing page slides down, Work stretches, one undo", () => {
    const { ed, ids } = workBoard();
    const before = {
      landing: outlineBox(ed, ids.landing),
      work: outlineBox(ed, ids.work),
      personal: outlineBox(ed, ids.personal),
    };
    // Tasks are added to Wesend; the block re-measures taller.
    ed.store.update(ids.wesendText, {
      data: {
        lines: ["# Wesend", ...Array.from({ length: 8 }, (_, i) => `[ ] task ${i}`)].map(line),
      },
    });
    ed.store.setMeasured(ids.wesendText, { w: 300, h: 380 });

    const text = ed.store.bounds(ids.wesendText)!;
    const wesend = outlineBox(ed, ids.wesend);
    const landing = outlineBox(ed, ids.landing);
    const work = outlineBox(ed, ids.work);
    expect(boxInside(text, loopOutline(ed.store.get(ids.wesend)!))).toBe(true);
    expect(boxesOverlap(wesend, landing)).toBe(false);
    expect(landing.y).toBeGreaterThan(before.landing.y);
    expect(landing.x).toBeCloseTo(before.landing.x, 0);
    // Landing page's heading moved with it.
    expect(
      boxInside(ed.store.bounds(ids.landingText)!, loopOutline(ed.store.get(ids.landing)!)),
    ).toBe(true);
    // Work stretched to hold it (mostly at the bottom: its drawn corners are round, so the
    // top may give a little); Personal below Work moved out of its way.
    expect(boxInside(landing, loopOutline(ed.store.get(ids.work)!))).toBe(true);
    expect(Math.abs(work.y - before.work.y)).toBeLessThan(AWARE_GAP);
    expect(work.y + work.h).toBeGreaterThan(before.work.y + before.work.h + 100);
    const personal = outlineBox(ed, ids.personal);
    expect(personal.y).toBeGreaterThanOrEqual(work.y + work.h + AWARE_GAP - 8);

    ed.history.undo();
    expect(outlineBox(ed, ids.landing).y).toBeCloseTo(before.landing.y, 0);
    expect(outlineBox(ed, ids.work).h).toBeCloseTo(before.work.h, 0);
    expect(outlineBox(ed, ids.personal).y).toBeCloseTo(before.personal.y, 0);
  });

  it("leaves the server's capture edits as the planner made them (they arrive by sync)", () => {
    const doc = new Y.Doc();
    const { ed, ids } = workBoard(doc);
    // The server's copy: the same board, edited by the section planner without awareness.
    const serverDoc = new Y.Doc();
    Y.applyUpdate(serverDoc, Y.encodeStateAsUpdate(doc));
    const server = createEditor({ doc: serverDoc, types: [textType] });
    server.store.setMeasured(ids.wesendText, { w: 300, h: 120 });
    server.store.setMeasured(ids.landingText, { w: 300, h: 120 });
    const sections = canvasItems(server);
    const ops = planAddLines(sections, ids.wesend, [line("[ ] from the bot")]);
    expect(ops.length).toBeGreaterThan(0);
    server.store.transact(() => applyOps(server, ops), "sync");
    const landing = outlineBox(ed, ids.landing);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(serverDoc, Y.encodeStateVector(doc)), "sync");
    // Synced in as planned: nothing extra moved here.
    expect(outlineBox(ed, ids.landing)).toEqual(landing);
    for (const id of Object.values(ids)) expect(ed.store.get(id)!.y).toBe(server.store.get(id)!.y);
    expect(ed.history.canUndo).toBe(false);
  });
});
