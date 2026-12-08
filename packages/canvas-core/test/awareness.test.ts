import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { awareness, awarenessOf, type AwarenessOptions } from "../src/awareness.js";
import {
  anyObject,
  createEditor,
  defineItemType,
  type Box,
  type DomRender,
  type Editor,
} from "../src/index.js";

interface BoxData {
  frame?: boolean;
  pin?: boolean;
}

/** A plain box; `frame: true` makes it a container. */
const boxType = defineItemType<BoxData, DomRender<BoxData>>({
  type: "box",
  version: 1,
  schema: anyObject<BoxData>(),
  create: (init) => ({ ...init }),
  bounds: (it, measured) => ({
    x: it.x,
    y: it.y,
    w: (measured?.w ?? it.w) * it.scale,
    h: (measured?.h ?? it.h) * it.scale,
  }),
  render: () => {},
});

const GAP = 20;

function setup(opts: AwarenessOptions = {}, doc = new Y.Doc()): Editor {
  return createEditor({
    doc,
    types: [boxType],
    plugins: [
      awareness({
        gap: GAP,
        container: (it) => (it.data as BoxData).frame === true,
        glideMs: 0,
        ...opts,
      }),
    ],
  });
}

function add(ed: Editor, x: number, y: number, w: number, h: number, data: BoxData = {}): string {
  return ed.store.create({ type: "box", x, y, w, h, data });
}

const b = (ed: Editor, id: string) => ed.store.bounds(id) as Box;
const overlap = (a: Box, c: Box) =>
  a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
const inside = (outer: Box, inner: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

describe("awareness: overlap resolution", () => {
  it("pushes a sibling the item grew into down, with the gap", () => {
    const ed = setup();
    const a = add(ed, 0, 0, 200, 100);
    const c = add(ed, 0, 140, 200, 100);
    ed.store.update(a, { h: 160 });
    expect(b(ed, c)).toMatchObject({ x: 0, y: 160 + GAP });
  });

  it("pushes right when that is the shorter way out", () => {
    const ed = setup();
    const a = add(ed, 0, 0, 100, 300);
    const c = add(ed, 140, 0, 100, 300);
    ed.store.update(a, { w: 160 });
    expect(b(ed, c)).toMatchObject({ x: 160 + GAP, y: 0 });
  });

  it("leaves things that don't overlap, non-solid items and the changed items alone", () => {
    const ed = setup({ solid: (it) => !(it.data as BoxData).pin });
    const a = add(ed, 0, 0, 100, 100);
    const far = add(ed, 0, 500, 100, 100);
    const ghost = add(ed, 0, 120, 100, 100, { pin: true }); // not solid: passes under
    ed.store.update(a, { h: 200 });
    expect(b(ed, far).y).toBe(500);
    expect(b(ed, ghost).y).toBe(120);
    // A multi-item move doesn't push its own members apart.
    const p = add(ed, 1000, 0, 100, 100);
    const q = add(ed, 1050, 50, 100, 100);
    ed.store.transact(() => {
      ed.store.update(p, { x: 1100 });
      ed.store.update(q, { x: 1150 });
    });
    expect(b(ed, q)).toMatchObject({ x: 1150, y: 50 });
  });

  it("never reacts to remote changes", () => {
    const docA = new Y.Doc(),
      docB = new Y.Doc();
    const ed = setup({}, docA);
    const remote = createEditor({ doc: docB, types: [boxType] });
    const a = add(ed, 0, 0, 200, 100);
    const c = add(ed, 0, 140, 200, 100);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    // The other client grows `a`; this one receives it.
    remote.store.update(a, { h: 300 });
    const before = Y.encodeStateVector(docA);
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB, before));
    expect(b(ed, a).h).toBe(300);
    expect(b(ed, c).y).toBe(140); // left to the client that made the change
  });

  it("does nothing mid-drag, then resolves when the gesture ends, in its undo step", () => {
    const ed = setup();
    const a = add(ed, 0, 0, 100, 100);
    const c = add(ed, 0, 300, 100, 100);
    ed.history.stopCapturing();
    ed.history.begin();
    for (let y = 0; y <= 260; y += 20) ed.store.update(a, { y });
    expect(b(ed, c).y).toBe(300); // passing over it moves nothing
    ed.history.end();
    expect(b(ed, c).y).toBe(260 + 100 + GAP);
    ed.history.undo();
    expect(b(ed, a).y).toBe(0);
    expect(b(ed, c).y).toBe(300);
  });

  it("undoes the change and its pushes in one step", () => {
    const ed = setup();
    const a = add(ed, 0, 0, 200, 100);
    const c = add(ed, 0, 140, 200, 100);
    ed.history.stopCapturing();
    ed.store.update(a, { h: 200 });
    expect(b(ed, c).y).toBe(220);
    ed.history.undo();
    expect(b(ed, a).h).toBe(100);
    expect(b(ed, c).y).toBe(140);
    ed.history.redo();
    expect(b(ed, c).y).toBe(220);
  });
});

describe("awareness: cascade", () => {
  /** A column of boxes 10px apart. */
  const column = (ed: Editor, n: number) =>
    Array.from({ length: n }, (_, i) => add(ed, 0, i * 110, 100, 100));

  it("cascades down a column without leaving overlaps", () => {
    const ed = setup();
    const ids = column(ed, 3);
    ed.store.update(ids[0]!, { h: 150 });
    const boxes = ids.map((id) => b(ed, id));
    expect(boxes[1]!.y).toBe(150 + GAP);
    expect(boxes[2]!.y).toBe(boxes[1]!.y + 100 + GAP);
  });

  it("past the limit, moves the rest of the column together", () => {
    const ed = setup({ maxCascade: 2 });
    const ids = column(ed, 7);
    const old = ids.map((id) => b(ed, id).y);
    ed.store.update(ids[0]!, { h: 400 });
    const boxes = ids.map((id) => b(ed, id));
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i]!, boxes[j]!)).toBe(false);
    // Levels 1 and 2 are pushed one by one; from 3 on the column keeps its spacing.
    expect(boxes[1]!.y).toBe(400 + GAP);
    expect(boxes[2]!.y).toBe(boxes[1]!.y + 100 + GAP);
    const d = boxes[3]!.y - old[3]!;
    for (let i = 4; i < ids.length; i++) expect(boxes[i]!.y - old[i]!).toBe(d);
    expect(boxes.every((x) => x.x === 0)).toBe(true);
  });
});

describe("awareness: containers", () => {
  it("grows the container up the chain and carries a pushed container's contents", () => {
    const ed = setup();
    // Work holds two projects; Wesend holds a text box that will grow.
    const work = add(ed, 0, 0, 600, 600, { frame: true });
    const wesend = add(ed, 20, 20, 400, 200, { frame: true });
    const text = add(ed, 40, 40, 300, 100);
    const landing = add(ed, 20, 260, 400, 200, { frame: true });
    const inLanding = add(ed, 40, 300, 300, 100);
    const outside = add(ed, 700, 0, 100, 100);
    ed.history.stopCapturing();

    ed.store.update(text, { h: 300 });

    const wb = b(ed, wesend);
    expect(inside(wb, b(ed, text))).toBe(true);
    expect(wb.y + wb.h).toBeGreaterThanOrEqual(40 + 300 + GAP);
    // Landing page slid down below Wesend, with what's inside it.
    const lb = b(ed, landing);
    expect(lb.y).toBe(wb.y + wb.h + GAP);
    expect(b(ed, inLanding).y).toBe(300 + (lb.y - 260));
    expect(overlap(wb, lb)).toBe(false);
    // Work stretched to hold both; nothing outside moved.
    const kb = b(ed, work);
    expect(inside(kb, lb)).toBe(true);
    expect(kb.x).toBe(0);
    expect(kb.y).toBe(0);
    expect(b(ed, outside)).toMatchObject({ x: 700, y: 0 });

    ed.history.undo();
    expect(b(ed, landing).y).toBe(260);
    expect(b(ed, work).h).toBe(600);
    expect(b(ed, wesend).h).toBe(200);
  });

  it("judges a grown item's container from where it was", () => {
    const ed = setup();
    const frame = add(ed, 0, 0, 300, 200, { frame: true });
    const text = add(ed, 20, 20, 200, 100);
    // Grows well past the frame's edge: its centre is outside now, but it stays a member.
    ed.store.update(text, { w: 600, h: 400 });
    expect(inside(b(ed, frame), b(ed, text))).toBe(true);
  });

  it("an item dropped into a container makes it grow, and pushes the container's siblings", () => {
    const ed = setup();
    const frame = add(ed, 0, 0, 300, 200, { frame: true });
    const below = add(ed, 0, 230, 300, 100);
    const loose = add(ed, 800, 800, 200, 100);
    ed.store.update(loose, { x: 100, y: 120 }); // centre inside, bottom past the edge
    const fb = b(ed, frame);
    expect(inside(fb, b(ed, loose))).toBe(true);
    expect(b(ed, below).y).toBe(fb.y + fb.h + GAP);
  });
});

describe("awareness: measured sizes", () => {
  it("re-measured items this client just changed push their neighbours, in the same step", () => {
    const ed = setup();
    const a = add(ed, 0, 0, 200, 100);
    const c = add(ed, 0, 140, 200, 100);
    ed.history.stopCapturing();
    ed.store.update(a, { data: { frame: false } }); // content changed; size comes later
    ed.history.stopCapturing(); // even when the step was already closed
    ed.store.setMeasured(a, { w: 200, h: 180 });
    expect(b(ed, c).y).toBe(180 + GAP);
    ed.history.undo();
    expect(b(ed, c).y).toBe(140);
  });

  it("ignores measurements of items nobody here changed (loading, remote edits)", () => {
    const ed = setup();
    const a = add(ed, 0, 0, 200, 100);
    const c = add(ed, 0, 140, 200, 100);
    const t = Date.now();
    // Past the watch window.
    const api = awarenessOf(ed)!;
    expect(api.enabled).toBe(true);
    const realNow = performance.now.bind(performance);
    performance.now = () => realNow() + 5000;
    try {
      ed.store.setMeasured(a, { w: 200, h: 180 });
    } finally {
      performance.now = realNow;
    }
    expect(Date.now() - t).toBeLessThan(1000);
    expect(b(ed, c).y).toBe(140);
  });
});

describe("awareness: bypass", () => {
  it("leaves a change where it lands while bypass is on", () => {
    let free = true;
    const ed = setup({ bypass: () => free });
    const a = add(ed, 0, 0, 200, 100);
    const c = add(ed, 0, 140, 200, 100);
    ed.store.update(a, { h: 200 });
    expect(b(ed, c).y).toBe(140);
    free = false;
    ed.store.update(a, { h: 210 });
    expect(b(ed, c).y).toBe(210 + GAP);
  });
});

describe("awareness: api", () => {
  it("previews without writing, resolves on demand, and keeps stats", () => {
    const ed = setup();
    const api = awarenessOf(ed)!;
    api.setEnabled(false);
    const a = add(ed, 0, 0, 200, 200);
    const c = add(ed, 0, 100, 200, 100);
    expect(b(ed, c).y).toBe(100);
    const plan = api.preview([a]);
    expect(plan.pushed.get(c)).toMatchObject({ y: 200 + GAP });
    expect(b(ed, c).y).toBe(100);
    api.setEnabled(true);
    api.resolve([a]);
    expect(b(ed, c).y).toBe(200 + GAP);
    expect(api.stats.resolves).toBeGreaterThan(0);
  });

  it("is off unless installed", () => {
    const ed = createEditor({ types: [boxType] });
    expect(awarenessOf(ed)).toBeUndefined();
    const a = ed.store.create({ type: "box", x: 0, y: 0, w: 100, h: 100 });
    const c = ed.store.create({ type: "box", x: 0, y: 50, w: 100, h: 100 });
    ed.store.update(a, { h: 200 });
    expect(ed.store.bounds(c)!.y).toBe(50);
  });
});

describe("awareness: editing in place", () => {
  it("holds size changes while an item is edited and resolves them when the edit lands", () => {
    let editing: string | null = null;
    const ed = setup({ editing: (it) => it.id === editing });
    const a = add(ed, 0, 0, 200, 100);
    const c = add(ed, 0, 140, 200, 100);
    editing = a;
    for (let h = 110; h <= 200; h += 10) ed.store.setMeasured(a, { w: 200, h });
    expect(b(ed, c).y).toBe(140); // nothing moves while typing
    editing = null;
    ed.store.update(a, { data: { frame: false } }); // the edit is committed
    expect(b(ed, c).y).toBe(200 + GAP);
  });
});

describe("awareness: drag preview", () => {
  it("shows ghosts of where neighbours will go while dragging, and applies them on drop", () => {
    vi.useFakeTimers();
    try {
      const ed = setup({ previewMs: 50 });
      const el = document.createElement("div");
      document.body.append(el);
      ed.mount(el);
      const a = add(ed, 0, 0, 100, 100);
      const c = add(ed, 0, 300, 100, 100);
      const ghosts = () => el.querySelectorAll(".cv-ghost");
      ed.history.begin();
      ed.store.update(a, { y: 260 });
      expect(ghosts()).toHaveLength(0); // throttled
      vi.advanceTimersByTime(60);
      expect(ghosts()).toHaveLength(1);
      expect(b(ed, c).y).toBe(300); // only a preview
      // Moving on refreshes it; moving away clears it.
      ed.store.update(a, { y: 600 });
      vi.advanceTimersByTime(60);
      expect(ghosts()).toHaveLength(0);
      ed.store.update(a, { y: 280 });
      vi.advanceTimersByTime(60);
      const g = ghosts()[0] as HTMLElement;
      const at = ed.worldToScreen({ x: 0, y: 280 + 100 + GAP });
      expect(g.style.transform.replace(/\s/g, "")).toBe(`translate(${at.x}px,${at.y}px)`);
      ed.history.end();
      expect(ghosts()).toHaveLength(0);
      expect(b(ed, c).y).toBe(280 + 100 + GAP);
      ed.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a drag put back where it started pushes nothing", () => {
    const ed = setup();
    awarenessOf(ed)!.setEnabled(false);
    const a = add(ed, 0, 0, 100, 100);
    const c = add(ed, 0, 50, 100, 100); // already overlapping
    awarenessOf(ed)!.setEnabled(true);
    ed.history.begin();
    ed.store.update(a, { x: 300 });
    ed.store.update(a, { x: 0 }); // cancelled
    ed.history.end();
    expect(b(ed, c).y).toBe(50);
  });
});

describe("awareness: pinned items", () => {
  it("never pushes a pinned item, and moves others past it", () => {
    const ed = setup({ pinned: (it) => (it.data as BoxData).pin === true });
    const a = add(ed, 0, 0, 200, 100);
    const pin = add(ed, 0, 140, 200, 100, { pin: true });
    ed.store.update(a, { h: 200 });
    expect(b(ed, pin).y).toBe(140); // stays, overlapping what you grew onto it
    // Something pushed toward it lands below it instead.
    const c = add(ed, 300, 0, 200, 100);
    const d = add(ed, 300, 140, 200, 100);
    const p2 = add(ed, 300, 300, 200, 100, { pin: true });
    ed.store.update(c, { h: 220 }); // d would be pushed to 240, onto the pinned one
    expect(b(ed, p2).y).toBe(300);
    expect(b(ed, d).y).toBe(300 + 100 + GAP);
  });
});

describe("awareness: stack mode", () => {
  it("keeps a stack container's items as a list, in order, and grows it", () => {
    const ed = setup({ stack: (it) => (it.data as BoxData).pin === true }); // pin = "stack" here
    const frame = add(ed, 0, 0, 400, 400, { frame: true, pin: true });
    const one = add(ed, 20, 20, 200, 80);
    const two = add(ed, 40, 160, 200, 80);
    const three = add(ed, 30, 300, 200, 60);
    awarenessOf(ed)!.arrange(frame);
    expect(b(ed, one)).toMatchObject({ x: 20, y: 20 });
    expect(b(ed, two)).toMatchObject({ x: 20, y: 20 + 80 + GAP });
    expect(b(ed, three)).toMatchObject({ x: 20, y: 20 + 160 + 2 * GAP });
    // The first grows: the rest follow, and the frame stretches.
    ed.store.update(one, { h: 300 });
    expect(b(ed, two).y).toBe(20 + 300 + GAP);
    expect(b(ed, three).y).toBe(20 + 380 + 2 * GAP);
    expect(inside(b(ed, frame), b(ed, three))).toBe(true);
    // Dropping one higher up reorders the list.
    ed.store.update(three, { y: 10 });
    expect(b(ed, three).y).toBe(10);
    expect(b(ed, one).y).toBe(10 + 60 + GAP);
  });
});
