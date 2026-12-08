import { describe, expect, it } from "vitest";
import {
  inkFromPoints,
  inkPoints,
  mapBox,
  resizeBox,
  snapResize,
  type InkData,
} from "../src/index.js";
import { makeEditor, pointer } from "./helpers.js";

const B = { x: 100, y: 100, w: 200, h: 100 };

describe("resizeBox", () => {
  it("edges change one dimension around the opposite side", () => {
    expect(resizeBox(B, "e", { x: 400, y: 999 })).toEqual({ x: 100, y: 100, w: 300, h: 100 });
    expect(resizeBox(B, "w", { x: 50, y: 0 })).toEqual({ x: 50, y: 100, w: 250, h: 100 });
    expect(resizeBox(B, "n", { x: 0, y: 40 })).toEqual({ x: 100, y: 40, w: 200, h: 160 });
    expect(resizeBox(B, "s", { x: 0, y: 150 })).toEqual({ x: 100, y: 100, w: 200, h: 50 });
  });

  it("corners resize width and height on their own", () => {
    expect(resizeBox(B, "se", { x: 500, y: 150 })).toEqual({ x: 100, y: 100, w: 400, h: 50 });
    expect(resizeBox(B, "nw", { x: 0, y: 50 })).toEqual({ x: 0, y: 50, w: 300, h: 150 });
  });

  it("Shift keeps the ratio; an edge grows the other side evenly", () => {
    expect(resizeBox(B, "se", { x: 500, y: 150 }, { keepAspect: true })).toEqual({
      x: 100,
      y: 100,
      w: 400,
      h: 200,
    });
    expect(resizeBox(B, "e", { x: 500, y: 0 }, { keepAspect: true })).toEqual({
      x: 100,
      y: 50,
      w: 400,
      h: 200,
    });
  });

  it("Alt resizes from the centre", () => {
    expect(resizeBox(B, "e", { x: 350, y: 0 }, { fromCenter: true })).toEqual({
      x: 50,
      y: 100,
      w: 300,
      h: 100,
    });
    expect(resizeBox(B, "se", { x: 350, y: 200 }, { fromCenter: true, keepAspect: true })).toEqual({
      x: 50,
      y: 75,
      w: 300,
      h: 150,
    });
  });

  it("never flips or collapses", () => {
    const r = resizeBox(B, "e", { x: -500, y: 0 }, { min: 4 });
    expect(r).toEqual({ x: 100, y: 100, w: 4, h: 100 });
  });

  it("mapBox moves and scales a box inside another", () => {
    expect(mapBox({ x: 150, y: 125, w: 50, h: 50 }, B, { x: 0, y: 0, w: 400, h: 50 })).toEqual({
      x: 100,
      y: 12.5,
      w: 100,
      h: 25,
    });
  });
});

describe("snapResize", () => {
  const target = { x: 420, y: 0, w: 100, h: 40 };

  it("snaps the dragged edge to a neighbour's edge and draws a guide", () => {
    const r = snapResize(B, "e", { x: 417, y: 0 }, {}, [target], 6);
    expect(r.box.w).toBe(320); // right edge at 420
    expect(r.guides.some((g) => g.axis === "x" && g.at === 420)).toBe(true);
  });

  it("leaves the box alone out of range, and keeps the aspect when snapping", () => {
    expect(snapResize(B, "e", { x: 400, y: 0 }, {}, [target], 6).box.w).toBe(300);
    const r = snapResize(B, "e", { x: 417, y: 0 }, { keepAspect: true }, [target], 6);
    expect(r.box.w).toBe(320);
    expect(r.box.h).toBe(160);
  });
});

describe("resizing in the editor", () => {
  const stroke = (ed: ReturnType<typeof makeEditor>) => {
    const pts = Array.from({ length: 30 }, (_, i) => ({
      x: 100 + i * 7,
      y: 100 + Math.sin(i / 3) * 50 + 50,
      p: 0.5,
    }));
    const ink = inkFromPoints(pts, { size: 4, pressure: false });
    const [id] = ed.createItems([{ type: "ink", ...ink, data: { ...ink.data }, scale: 2 }]);
    return id!;
  };

  it("stretches ink by its points: wider, same height, same pen", () => {
    const ed = makeEditor();
    const id = stroke(ed);
    const before = ed.store.get<InkData>(id)!;
    const box = ed.store.bounds(id)!;
    ed.selection.set([id]);
    const at = { x: box.x + box.w, y: box.y + box.h / 2 };
    ed.tools.dispatch("pointerDown", pointer(ed, at.x, at.y, { handle: "e" }));
    ed.tools.dispatch("pointerMove", pointer(ed, at.x + 200, at.y + 30, { handle: "e" }));
    ed.tools.dispatch("pointerUp", pointer(ed, at.x + 200, at.y + 30));
    const after = ed.store.get<InkData>(id)!;
    expect(after.scale).toBe(1);
    expect(after.data.size).toBe(before.data.size * before.scale); // the pen looks the same
    // The selection box's edge follows the pointer (within the 1px hit margin, which scaled
    // with the old scale).
    const nb = ed.store.bounds(id)!;
    expect(Math.abs(nb.x - box.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(nb.w - (box.w + 200))).toBeLessThanOrEqual(2);
    expect(Math.abs(nb.h - box.h)).toBeLessThanOrEqual(2);
    const xs = inkPoints(after.data).map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(after.w, 0);
    // One undo step restores the stroke.
    ed.history.undo();
    expect(ed.store.get<InkData>(id)).toMatchObject({ scale: 2, w: before.w, h: before.h });
  });

  it("keeps text-like items even: a corner on a 'scale' item keeps its shape", () => {
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note", x: 0, y: 0 }]);
    ed.selection.set([a!]);
    ed.tools.dispatch("pointerDown", pointer(ed, 100, 40, { handle: "se" }));
    ed.tools.dispatch("pointerMove", pointer(ed, 300, 60, { handle: "se" }));
    ed.tools.dispatch("pointerUp", pointer(ed, 300, 60));
    expect(ed.store.get(a!)).toMatchObject({ x: 0, y: 0, scale: 3 });
  });

  it("Alt resizes ink around its centre", () => {
    const ed = makeEditor();
    const id = stroke(ed);
    const box = ed.store.bounds(id)!;
    const cx = box.x + box.w / 2;
    ed.selection.set([id]);
    const at = { x: box.x + box.w, y: box.y + box.h / 2 };
    ed.tools.dispatch("pointerDown", pointer(ed, at.x, at.y, { handle: "e", alt: true }));
    ed.tools.dispatch("pointerMove", pointer(ed, at.x + 100, at.y, { handle: "e", alt: true }));
    ed.tools.dispatch("pointerUp", pointer(ed, at.x + 100, at.y));
    const nb = ed.store.bounds(id)!;
    expect(nb.x + nb.w / 2).toBeCloseTo(cx, 0);
    expect(nb.w).toBeGreaterThan(box.w + 150);
  });

  it("snaps a resized edge to a neighbour", () => {
    const ed = makeEditor();
    const id = stroke(ed);
    const box = ed.store.bounds(id)!;
    ed.camera.setViewportSize({ w: 2000, h: 2000 });
    ed.createItems([{ type: "note", x: box.x + box.w + 103, y: box.y + 400 }]);
    ed.selection.set([id]);
    const at = { x: box.x + box.w, y: box.y + box.h / 2 };
    ed.tools.dispatch("pointerDown", pointer(ed, at.x, at.y, { handle: "e" }));
    ed.tools.dispatch("pointerMove", pointer(ed, at.x + 100, at.y, { handle: "e" }));
    expect(ed.snapping.guides.length).toBeGreaterThan(0);
    ed.tools.dispatch("pointerUp", pointer(ed, at.x + 100, at.y));
    const nb = ed.store.bounds(id)!;
    expect(Math.abs(nb.x + nb.w - (box.x + box.w + 103))).toBeLessThanOrEqual(1);
  });
});

describe("transformEnd", () => {
  it("fires inside the gesture's undo step, so a listener's edit undoes with it", () => {
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note", x: 0, y: 0 }]);
    ed.history.stopCapturing();
    ed.on("transformEnd", ({ ids }) =>
      ids.forEach((id) => ed.store.update(id, { meta: { t: 1 } })),
    );
    ed.selection.set([a!]);
    ed.tools.dispatch("pointerDown", pointer(ed, 50, 20));
    ed.tools.dispatch("pointerMove", pointer(ed, 150, 20, { itemId: a! }));
    ed.tools.dispatch("pointerUp", pointer(ed, 150, 20, { itemId: a! }));
    expect(ed.store.get(a!)).toMatchObject({ x: 100, meta: { t: 1 } });
    ed.history.undo();
    expect(ed.store.get(a!)!.x).toBe(0);
    expect(ed.store.get(a!)!.meta.t).toBeUndefined();
  });
});
