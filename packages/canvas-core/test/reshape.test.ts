import { describe, expect, it } from "vitest";
import {
  bendPoints,
  inkFromPoints,
  MAX_RESHAPE_POINTS,
  reshapeHandles,
  shapePoints,
  worldInkPoints,
  type InkData,
} from "../src/index.js";
import { makeEditor, pointer } from "./helpers.js";

const loop = Array.from({ length: 400 }, (_, i) => {
  const a = (i / 400) * Math.PI * 2.05;
  return { x: 300 + Math.cos(a) * 200 + Math.sin(a * 5) * 4, y: 200 + Math.sin(a) * 120, p: 0.5 };
});

describe("reshapeHandles", () => {
  it("picks a handful of points along a long stroke, ends included", () => {
    const h = reshapeHandles(loop);
    expect(h.length).toBeLessThanOrEqual(MAX_RESHAPE_POINTS);
    expect(h.length).toBeGreaterThanOrEqual(5);
    expect(h[0]).toBe(0);
    expect(h.at(-1)).toBe(loop.length - 1);
    expect([...h].sort((a, b) => a - b)).toEqual(h);
  });

  it("gives a near-perfect rectangle more than its four corners", () => {
    const rect = shapePoints("rect", { x: 0, y: 0 }, { x: 400, y: 300 }, 1);
    expect(reshapeHandles(rect).length).toBeGreaterThanOrEqual(8);
  });
});

describe("bendPoints", () => {
  const line = Array.from({ length: 101 }, (_, i) => ({ x: i * 4, y: 0 }));
  const handles = [0, 25, 50, 75, 100];

  it("moves the point fully, its neighbours not at all, and blends in between", () => {
    const out = bendPoints(line, handles, 2, { x: 0, y: 40 });
    expect(out[50]!.y).toBe(40);
    expect(out[25]!.y).toBe(0);
    expect(out[75]!.y).toBe(0);
    expect(out[10]!.y).toBe(0);
    expect(out[37]!.y).toBeGreaterThan(0);
    expect(out[37]!.y).toBeLessThan(40);
    // Smooth: no step bigger than a few pixels between neighbours.
    for (let i = 1; i < out.length; i++)
      expect(Math.abs(out[i]!.y - out[i - 1]!.y)).toBeLessThan(6);
  });
});

describe("reshaping in the editor", () => {
  const draw = (ed: ReturnType<typeof makeEditor>) => {
    const ink = inkFromPoints(loop, { size: 3, pressure: false });
    return ed.createItems([{ type: "ink", ...ink, data: { ...ink.data } }])[0]!;
  };

  it("opens on an ink item, bends the outline by a dragged point, one undo per drag", () => {
    const ed = makeEditor();
    const id = draw(ed);
    ed.history.stopCapturing();
    ed.open(id);
    expect(ed.reshape.id).toBe(id);
    expect(ed.selection.ids).toEqual([id]);
    const pts = ed.reshape.points;
    expect(pts.length).toBeGreaterThanOrEqual(5);
    const k = Math.floor(pts.length / 2);
    const p = pts[k]!;
    ed.tools.dispatch("pointerDown", pointer(ed, p.x, p.y, { handle: `p:${k}` }));
    ed.tools.dispatch("pointerMove", pointer(ed, p.x + 30, p.y + 60, { handle: `p:${k}` }));
    ed.tools.dispatch("pointerMove", pointer(ed, p.x + 60, p.y + 90, { handle: `p:${k}` }));
    ed.tools.dispatch("pointerUp", pointer(ed, p.x + 60, p.y + 90));
    const moved = ed.reshape.points[k]!;
    expect(moved.x).toBeCloseTo(p.x + 60, 0);
    expect(moved.y).toBeCloseTo(p.y + 90, 0);
    // Its neighbours stayed.
    expect(ed.reshape.points[k - 1]!.x).toBeCloseTo(pts[k - 1]!.x, 0);
    ed.history.undo();
    expect(ed.reshape.points[k]!.x).toBeCloseTo(p.x, 0);
    expect(ed.reshape.id).toBe(id);
  });

  it("turns a shape into a freehand stroke and keeps the pen", () => {
    const ed = makeEditor();
    ed.tools.set("ellipse");
    ed.tools.dispatch("pointerDown", pointer(ed, 0, 0));
    ed.tools.dispatch("pointerMove", pointer(ed, 200, 100));
    ed.tools.dispatch("pointerUp", pointer(ed, 200, 100));
    const id = ed.store.ids()[0]!;
    const size = ed.store.get<InkData>(id)!.data.size;
    ed.tools.set("select");
    ed.open(id);
    const p = ed.reshape.points[2]!;
    ed.tools.dispatch("pointerDown", pointer(ed, p.x, p.y, { handle: "p:2" }));
    ed.tools.dispatch("pointerMove", pointer(ed, p.x - 40, p.y, { handle: "p:2" }));
    ed.tools.dispatch("pointerUp", pointer(ed, p.x - 40, p.y));
    const it = ed.store.get<InkData>(id)!;
    expect(it.data.shape).toBeNull();
    expect(it.data.even).toBe(true); // still drawn with the shape's pen
    expect(it.data.size).toBe(size);
    expect(worldInkPoints(it).length).toBeGreaterThan(20);
  });

  it("leaves on Escape-like stop, a different selection, or a press elsewhere", () => {
    const ed = makeEditor();
    const id = draw(ed);
    const [note] = ed.createItems([{ type: "note", x: 900, y: 900 }]);
    ed.open(id);
    ed.selection.set([note!]);
    expect(ed.reshape.id).toBeNull();
    ed.open(id);
    ed.tools.dispatch("pointerDown", pointer(ed, 2000, 2000));
    ed.tools.dispatch("pointerUp", pointer(ed, 2000, 2000));
    expect(ed.reshape.id).toBeNull();
    ed.open(id);
    ed.reshape.stop();
    expect(ed.reshape.id).toBeNull();
    // Non-ink items don't reshape.
    ed.open(note!);
    expect(ed.reshape.id).toBeNull();
  });
});
