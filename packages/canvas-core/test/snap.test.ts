import { describe, expect, it } from "vitest";
import { nearestInDirection, snapMove } from "../src/snap.js";
import { makeEditor, pointer } from "./helpers.js";

const b = (x: number, y: number, w = 100, h = 40) => ({ x, y, w, h });

describe("snapMove", () => {
  it("snaps a left edge to a nearby left edge and draws a guide across both", () => {
    const r = snapMove(b(103, 200), [b(100, 0)], 6);
    expect(r.dx).toBe(-3);
    expect(r.dy).toBe(0);
    expect(r.guides).toContainEqual({ axis: "x", at: 100, from: 0, to: 240 });
  });

  it("snaps centres and right edges, picking the closest anchor", () => {
    // moving centre x = 152, target centre x = 150 → -2; right edges 202 vs 300 → far
    const r = snapMove(b(102, 300, 100), [b(50, 0, 200)], 6);
    expect(r.dx).toBe(-2);
    expect(r.guides.map((g) => g.at)).toContain(150);
  });

  it("snaps both axes independently", () => {
    const r = snapMove(b(204, 97), [b(200, 0), b(0, 100)], 6);
    expect(r).toMatchObject({ dx: -4, dy: 3 });
    expect(r.guides.some((g) => g.axis === "x" && g.at === 200)).toBe(true);
    expect(r.guides.some((g) => g.axis === "y" && g.at === 100)).toBe(true);
  });

  it("leaves the box alone outside the threshold", () => {
    expect(snapMove(b(110, 500), [b(100, 0)], 6)).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it("one guide per line even when several targets share it", () => {
    const r = snapMove(b(101, 200), [b(100, 0), b(100, 400)], 6);
    expect(r.guides.filter((g) => g.axis === "x" && g.at === 100)).toEqual([
      { axis: "x", at: 100, from: 0, to: 440 },
    ]);
  });
});

describe("nearestInDirection", () => {
  const items = [
    { id: "right", box: b(300, 0) },
    { id: "rightFar", box: b(900, 0) },
    { id: "below", box: b(0, 200) },
    { id: "diag", box: b(250, 260) },
  ];
  const from = b(0, 0);

  it("picks the closest item roughly in line", () => {
    expect(nearestInDirection(from, items, "right")).toBe("right");
    expect(nearestInDirection(from, items, "down")).toBe("below");
  });

  it("returns null when nothing lies that way", () => {
    expect(nearestInDirection(from, items, "left")).toBeNull();
    expect(nearestInDirection(from, items, "up")).toBeNull();
  });
});

describe("editor snapping", () => {
  it("snaps a dragged item to its neighbour and clears the guides afterwards", () => {
    const ed = makeEditor();
    const [, moving] = ed.createItems([
      { type: "note", x: 0, y: 0 },
      { type: "note", x: 0, y: 200 },
    ]);
    ed.tools.dispatch("pointerDown", pointer(ed, 10, 210));
    ed.tools.dispatch("pointerMove", pointer(ed, 14, 230, { itemId: moving! }));
    expect(ed.store.get(moving!)).toMatchObject({ x: 0, y: 220 });
    expect(ed.snapping.guides.length).toBeGreaterThan(0);
    ed.tools.dispatch("pointerUp", pointer(ed, 14, 230, { itemId: moving! }));
    expect(ed.snapping.guides).toEqual([]);
  });

  it("holding the mod key skips snapping", () => {
    const ed = makeEditor();
    const [, moving] = ed.createItems([
      { type: "note", x: 0, y: 0 },
      { type: "note", x: 0, y: 200 },
    ]);
    ed.tools.dispatch("pointerDown", pointer(ed, 10, 210));
    ed.tools.dispatch("pointerMove", pointer(ed, 14, 230, { itemId: moving!, mod: true }));
    expect(ed.store.get(moving!)).toMatchObject({ x: 4, y: 220 });
  });

  it("can be turned off", () => {
    const ed = makeEditor({ snapping: false });
    const [, moving] = ed.createItems([
      { type: "note", x: 0, y: 0 },
      { type: "note", x: 0, y: 200 },
    ]);
    ed.tools.dispatch("pointerDown", pointer(ed, 10, 210));
    ed.tools.dispatch("pointerMove", pointer(ed, 14, 230, { itemId: moving! }));
    expect(ed.store.get(moving!)).toMatchObject({ x: 4 });
    ed.snapping.setEnabled(true);
    expect(ed.snapping.enabled).toBe(true);
  });
});

describe("keyboard navigation", () => {
  it("moves the selection to the nearest item in a direction", () => {
    const ed = makeEditor();
    const [a, right, below] = ed.createItems([
      { type: "note", x: 0, y: 0 },
      { type: "note", x: 300, y: 0 },
      { type: "note", x: 0, y: 200 },
    ]);
    ed.selection.set([a!]);
    expect(ed.commands.selectInDirection("right")).toBe(right);
    expect(ed.selection.ids).toEqual([right]);
    ed.selection.set([a!]);
    expect(ed.commands.selectInDirection("down")).toBe(below);
    expect(ed.commands.selectInDirection("down")).toBeNull();
    expect(ed.selection.ids).toEqual([below]);
  });

  it("starts from the viewport centre when nothing is selected", () => {
    const ed = makeEditor();
    const [, , mid] = ed.createItems([
      { type: "note", x: -2000, y: 0 },
      { type: "note", x: 2000, y: 0 },
      { type: "note", x: 500, y: 280 },
    ]);
    ed.camera.setViewportSize({ w: 800, h: 600 });
    expect(ed.commands.selectInDirection("right")).toBe(mid);
  });
});
