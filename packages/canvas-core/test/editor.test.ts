import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { InkData } from "../src/index.js";
import { makeEditor, pointer } from "./helpers.js";

describe("editor", () => {
  it("creates and deletes with events", () => {
    const ed = makeEditor();
    const created = vi.fn();
    const deleted = vi.fn();
    ed.on("itemCreate", created);
    ed.on("itemDelete", deleted);
    const [a, b] = ed.createItems([
      { type: "note", data: { text: "a" } },
      { type: "note", data: { text: "b" } },
    ]);
    expect(created).toHaveBeenCalledWith({ ids: [a, b] });
    ed.selection.set([a!]);
    ed.deleteItems([a!]);
    expect(deleted.mock.calls[0]![0].ids).toEqual([a]);
    expect(ed.selection.ids).toEqual([]);
    expect(ed.store.has(b!)).toBe(true);
  });

  it("hit-tests the topmost item", () => {
    const ed = makeEditor();
    const [low, high] = ed.createItems([
      { type: "note", x: 0, y: 0 },
      { type: "note", x: 50, y: 10 },
    ]);
    expect(ed.hitTest({ x: 60, y: 20 })).toBe(high);
    expect(ed.hitTest({ x: 10, y: 10 })).toBe(low);
    expect(ed.hitTest({ x: 500, y: 500 })).toBeNull();
    ed.commands.sendToBack([high!]);
    expect(ed.hitTest({ x: 60, y: 20 })).toBe(low);
    ed.commands.bringToFront([high!]);
    expect(ed.hitTest({ x: 60, y: 20 })).toBe(high);
  });

  it("nudges the selection in one undo step", () => {
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note", x: 0, y: 0 }]);
    ed.history.stopCapturing();
    ed.selection.set([a!]);
    ed.commands.nudge(10, 5);
    expect(ed.store.get(a!)).toMatchObject({ x: 10, y: 5 });
    ed.history.undo();
    expect(ed.store.get(a!)).toMatchObject({ x: 0, y: 0 });
  });

  it("a whole drag is one undo step, however slow", () => {
    vi.useFakeTimers();
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note", x: 0, y: 0 }]);
    ed.history.stopCapturing();
    ed.tools.dispatch("pointerDown", pointer(ed, 10, 10));
    for (let i = 1; i <= 10; i++) {
      if (i > 1) vi.advanceTimersByTime(700); // longer than the capture timeout between moves
      ed.tools.dispatch("pointerMove", pointer(ed, 10 + i * 10, 10, { itemId: a! }));
    }
    ed.tools.dispatch("pointerUp", pointer(ed, 110, 10));
    expect(ed.store.get(a!)!.x).toBe(100);
    ed.history.undo();
    expect(ed.store.get(a!)!.x).toBe(0);
    vi.useRealTimers();
  });

  it("never undoes remote edits", () => {
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note", x: 0 }]);
    ed.history.stopCapturing();
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(ed.doc));
    remote.getMap<Y.Map<unknown>>("items").get(a!)!.set("x", 999);
    Y.applyUpdate(ed.doc, Y.encodeStateAsUpdate(remote));
    expect(ed.store.get(a!)!.x).toBe(999);
    ed.history.undo(); // undoes the local create, not the remote move
    expect(ed.store.has(a!)).toBe(false);
  });

  it("marquee selects what it touches; shift keeps the old selection", () => {
    const ed = makeEditor();
    const [a, b, c] = ed.createItems([
      { type: "note", x: 0, y: 0 },
      { type: "note", x: 200, y: 0 },
      { type: "note", x: 400, y: 400 },
    ]);
    ed.tools.dispatch("pointerDown", pointer(ed, -20, -20));
    ed.tools.dispatch("pointerMove", pointer(ed, 250, 20));
    ed.tools.dispatch("pointerUp", pointer(ed, 250, 20));
    expect([...ed.selection.ids].sort()).toEqual([a!, b!].sort());
    ed.tools.dispatch("pointerDown", pointer(ed, 390, 390, { shift: true }));
    ed.tools.dispatch("pointerMove", pointer(ed, 450, 450, { shift: true }));
    ed.tools.dispatch("pointerUp", pointer(ed, 450, 450, { shift: true }));
    expect(ed.selection.ids).toHaveLength(3);
    expect(ed.selection.has(c!)).toBe(true);
  });

  it("a click on empty canvas clears the selection and emits canvasClick", () => {
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note" }]);
    ed.selection.set([a!]);
    const click = vi.fn();
    ed.on("canvasClick", click);
    ed.tools.dispatch("pointerDown", pointer(ed, 500, 500));
    ed.tools.dispatch("pointerUp", pointer(ed, 500, 500));
    expect(ed.selection.ids).toEqual([]);
    expect(click).toHaveBeenCalledOnce();
  });

  it("long press emits hold without moving", () => {
    vi.useFakeTimers();
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note" }]);
    const hold = vi.fn();
    ed.on("hold", hold);
    ed.tools.dispatch("pointerDown", pointer(ed, 10, 10));
    vi.advanceTimersByTime(600);
    expect(hold).toHaveBeenCalledWith({ id: a });
    ed.tools.dispatch("pointerMove", pointer(ed, 60, 10));
    ed.tools.dispatch("pointerUp", pointer(ed, 60, 10));
    expect(ed.store.get(a!)!.x).toBe(0);
    vi.useRealTimers();
  });

  it("resizes by corner handle, scaling around the opposite corner", () => {
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note", x: 0, y: 0 }]);
    ed.selection.set([a!]);
    ed.tools.dispatch("pointerDown", pointer(ed, 100, 40, { handle: "se" }));
    ed.tools.dispatch("pointerMove", pointer(ed, 200, 80, { handle: "se" }));
    ed.tools.dispatch("pointerUp", pointer(ed, 200, 80));
    expect(ed.store.get(a!)).toMatchObject({ x: 0, y: 0, scale: 2 });
  });

  it("draws ink and emits strokeCommit", () => {
    const ed = makeEditor();
    ed.tools.set("draw");
    const commit = vi.fn();
    ed.on("strokeCommit", commit);
    ed.tools.dispatch("pointerDown", pointer(ed, 0, 0));
    for (let i = 1; i <= 20; i++)
      ed.tools.dispatch("pointerMove", pointer(ed, i * 5, Math.sin(i) * 10));
    ed.tools.dispatch("pointerUp", pointer(ed, 100, 0));
    expect(commit).toHaveBeenCalledOnce();
    const id = commit.mock.calls[0]![0].id as string;
    const ink = ed.store.get<InkData>(id)!;
    expect(ink.type).toBe("ink");
    expect(ink.data.points).toBeInstanceOf(Uint8Array);
    expect(ed.hitTest(ed.worldToScreen({ x: 50, y: Math.sin(10) * 10 }), 8)).toBe(id);
  });

  it("erases everything a sweep touches as one undo step", () => {
    const ed = makeEditor();
    const ids = ed.createItems([
      { type: "note", x: 0, y: 0 },
      { type: "note", x: 0, y: 100 },
      { type: "note", x: 0, y: 300 },
    ]);
    ed.history.stopCapturing();
    ed.tools.set("erase");
    ed.tools.dispatch("pointerDown", pointer(ed, 10, 10));
    ed.tools.dispatch("pointerMove", pointer(ed, 10, 120));
    ed.tools.dispatch("pointerUp", pointer(ed, 10, 120));
    expect(ed.store.size).toBe(1);
    ed.history.undo();
    expect(ed.store.size).toBe(3);
    expect(ids.every((id) => ed.store.has(id))).toBe(true);
  });

  it("duplicates the selection with an offset and selects the copies", () => {
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note", x: 10, y: 10, data: { text: "x" } }]);
    ed.selection.set([a!]);
    ed.clipboard.duplicate();
    expect(ed.store.size).toBe(2);
    const copy = ed.selection.ids[0]!;
    expect(copy).not.toBe(a);
    expect(ed.store.get(copy)).toMatchObject({ x: 34, y: 34, data: { text: "x" } });
  });

  it("pastes its own clipboard HTML and hands other content to the host", () => {
    const ed = makeEditor();
    const [a] = ed.createItems([{ type: "note", x: 0, y: 0, data: { text: "héllo ✓" } }]);
    const paste = vi.fn();
    ed.on("paste", paste);
    // build the same HTML copy() writes
    const payload = {
      canvas: 1,
      items: [
        {
          type: "note",
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          rotation: 0,
          scale: 1,
          data: { text: "héllo ✓" },
          meta: {},
        },
      ],
    };
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(payload))));
    const dt = {
      getData: (t: string) => (t === "text/html" ? `<meta data-canvas-clip="${b64}">` : ""),
      files: [],
    } as unknown as DataTransfer;
    ed.pasteFrom(dt, { x: 300, y: 300 });
    expect(ed.store.size).toBe(2);
    const copy = ed.selection.ids[0]!;
    expect(copy).not.toBe(a);
    expect(ed.store.get(copy)).toMatchObject({ x: 300, y: 300, data: { text: "héllo ✓" } });
    const plain = {
      getData: (t: string) => (t === "text/plain" ? "just text" : ""),
      files: [],
    } as unknown as DataTransfer;
    ed.pasteFrom(plain, { x: 0, y: 0 });
    expect(paste).toHaveBeenCalledWith(expect.objectContaining({ text: "just text" }));
  });
});
