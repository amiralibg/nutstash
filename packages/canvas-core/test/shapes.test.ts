import { describe, expect, it, vi } from "vitest";
import { constrainShape, inkPoints, shapeEnds, shapePoints, type InkData } from "../src/index.js";
import { makeEditor, pointer } from "./helpers.js";

const a = { x: 100, y: 100 },
  b = { x: 400, y: 250 };

describe("shapePoints", () => {
  it("is the same for a seed and differs between seeds", () => {
    expect(shapePoints("rect", a, b, 7)).toEqual(shapePoints("rect", a, b, 7));
    expect(shapePoints("rect", a, b, 7)).not.toEqual(shapePoints("rect", a, b, 8));
  });

  it("draws a rectangle along its box, wobbling a little, ends crossing", () => {
    const pts = shapePoints("rect", a, b, 3);
    for (const p of pts) {
      const d = Math.min(
        Math.abs(p.x - a.x),
        Math.abs(p.x - b.x),
        Math.abs(p.y - a.y),
        Math.abs(p.y - b.y),
      );
      expect(d).toBeLessThan(6);
    }
    // Every side is drawn, and the stroke runs past where it started.
    expect(pts.some((p) => Math.abs(p.x - b.x) < 4 && p.y > 200)).toBe(true);
    expect(pts.some((p) => Math.abs(p.y - b.y) < 4 && p.x < 200)).toBe(true);
    const last = pts.at(-1)!;
    expect(Math.abs(last.y - a.y)).toBeLessThan(8);
    expect(last.x).toBeGreaterThan(pts[0]!.x);
    // Not a ruler: the top edge isn't perfectly straight.
    const top = pts
      .filter((p) => p.y < a.y + 6 && p.x > a.x + 20 && p.x < b.x - 20)
      .map((p) => p.y);
    expect(Math.max(...top) - Math.min(...top)).toBeGreaterThan(0.3);
  });

  it("draws an ellipse inside its box whose ends overlap", () => {
    const pts = shapePoints("ellipse", a, b, 5);
    const cx = 250,
      cy = 175;
    for (const p of pts) {
      const r = Math.hypot((p.x - cx) / 150, (p.y - cy) / 75);
      expect(r).toBeGreaterThan(0.95);
      expect(r).toBeLessThan(1.06);
    }
    const ang = (p: { x: number; y: number }) => Math.atan2((p.y - cy) / 75, (p.x - cx) / 150);
    let swept = 0;
    for (let i = 1; i < pts.length; i++) {
      let d = ang(pts[i]!) - ang(pts[i - 1]!);
      if (d < -Math.PI) d += 2 * Math.PI;
      if (d > Math.PI) d -= 2 * Math.PI;
      swept += d;
    }
    expect(Math.abs(swept)).toBeGreaterThan(2 * Math.PI);
  });

  it("draws an arrow from a to b with a head behind the tip", () => {
    const pts = shapePoints("arrow", a, b, 9);
    expect(pts[0]).toMatchObject(a);
    const tipIdx = pts.findIndex((p) => Math.hypot(p.x - b.x, p.y - b.y) < 0.5);
    expect(tipIdx).toBeGreaterThan(0);
    // Barbs go back toward the start.
    const after = pts.slice(tipIdx + 1);
    expect(after.length).toBeGreaterThan(4);
    for (const p of after) expect(p.x).toBeLessThanOrEqual(b.x + 0.5);
  });

  it("Shift makes squares, circles and 15° arrows", () => {
    expect(constrainShape("rect", a, { x: 300, y: 150 })).toEqual({ x: 300, y: 300 });
    const r = constrainShape("arrow", a, { x: 300, y: 120 });
    const deg = (Math.atan2(r.y - a.y, r.x - a.x) * 180) / Math.PI;
    expect(Math.round(deg) % 15).toBe(0);
  });
});

describe("shape tools", () => {
  const drag = (
    ed: ReturnType<typeof makeEditor>,
    tool: string,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) => {
    ed.tools.set(tool);
    ed.tools.dispatch("pointerDown", pointer(ed, from.x, from.y));
    ed.tools.dispatch("pointerMove", pointer(ed, (from.x + to.x) / 2, (from.y + to.y) / 2));
    ed.tools.dispatch("pointerUp", pointer(ed, to.x, to.y));
  };

  it("commits an ink item that knows its shape and emits strokeCommit with it", () => {
    const ed = makeEditor();
    const commit = vi.fn();
    ed.on("strokeCommit", commit);
    drag(ed, "rect", a, b);
    expect(commit).toHaveBeenCalledOnce();
    const { id, shape } = commit.mock.calls[0]![0] as { id: string; shape: string };
    expect(shape).toBe("rect");
    const it = ed.store.get<InkData>(id)!;
    expect(it.type).toBe("ink");
    expect(it.data.shape).toMatchObject({ kind: "rect" });
    expect(shapeEnds(it)!.from.x).toBeCloseTo(a.x, 0);
    expect(shapeEnds(it)!.to.y).toBeCloseTo(b.y, 0);
  });

  it("ignores a click without a drag", () => {
    const ed = makeEditor();
    drag(ed, "ellipse", a, { x: a.x + 2, y: a.y + 1 });
    expect(ed.store.size).toBe(0);
  });

  it("redraws a resized shape at the new size with the same pen and seed", () => {
    const ed = makeEditor();
    drag(ed, "rect", a, b);
    const id = ed.store.ids()[0]!;
    const before = ed.store.get<InkData>(id)!;
    const box = ed.store.bounds(id)!;
    ed.tools.set("select");
    ed.selection.set([id]);
    const at = { x: box.x + box.w, y: box.y + box.h / 2 };
    ed.tools.dispatch("pointerDown", pointer(ed, at.x, at.y, { handle: "e" }));
    ed.tools.dispatch("pointerMove", pointer(ed, at.x + 300, at.y, { handle: "e" }));
    ed.tools.dispatch("pointerUp", pointer(ed, at.x + 300, at.y));
    const after = ed.store.get<InkData>(id)!;
    expect(after.data.size).toBe(before.data.size);
    expect(after.data.shape!.seed).toBe(before.data.shape!.seed);
    const ends = shapeEnds(after)!;
    expect(ends.to.x - ends.from.x).toBeGreaterThan(560);
    expect(Math.abs(ends.to.y - ends.from.y - 150)).toBeLessThan(3);
    // The wobble keeps a pen's size: points stay within a few pixels of the new box.
    for (const p of inkPoints(after.data)) {
      const wx = after.x + p.x,
        wy = after.y + p.y;
      const d = Math.min(
        Math.abs(wx - ends.from.x),
        Math.abs(wx - ends.to.x),
        Math.abs(wy - ends.from.y),
        Math.abs(wy - ends.to.y),
      );
      expect(d).toBeLessThan(8);
    }
  });

  it("attaches an arrow to the item its end lands on, and lets go when moved alone", () => {
    const ed = makeEditor();
    ed.camera.setViewportSize({ w: 2000, h: 2000 });
    const [note] = ed.createItems([{ type: "note", x: 500, y: 200 }]); // 100×40
    drag(ed, "arrow", { x: 100, y: 100 }, { x: 520, y: 215 });
    const arrow = ed.store.ids().find((id) => id !== note)!;
    expect(ed.store.get<InkData>(arrow)!.data.shape!.end).toMatchObject({ id: note });

    // Move the note: the arrow's end follows, its start stays.
    ed.tools.set("select");
    ed.selection.clear();
    ed.tools.dispatch("pointerDown", pointer(ed, 580, 230));
    ed.tools.dispatch("pointerMove", pointer(ed, 680, 430, { itemId: note! }));
    ed.tools.dispatch("pointerUp", pointer(ed, 680, 430, { itemId: note! }));
    const ends = shapeEnds(ed.store.get<InkData>(arrow)!)!;
    expect(ends.to.x).toBeCloseTo(620, 0);
    expect(ends.to.y).toBeCloseTo(415, 0);
    expect(ends.from).toMatchObject({ x: expect.closeTo(100, 0), y: expect.closeTo(100, 0) });
    // One undo puts the note and the arrow back.
    ed.history.undo();
    expect(shapeEnds(ed.store.get<InkData>(arrow)!)!.to.x).toBeCloseTo(520, 0);

    // Drag the arrow away by itself: it lets go of the note.
    ed.emit("transformEnd", { ids: [arrow], kind: "move" });
    expect(ed.store.get<InkData>(arrow)!.data.shape!.end).toBeNull();
  });
});
