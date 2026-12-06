import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { anyObject, defineItemType, Store, type AnyItemType } from "../src/index.js";
import { noteType } from "./helpers.js";

const types = () => new Map<string, AnyItemType>([[noteType.type, noteType as AnyItemType]]);

describe("store", () => {
  it("creates, reads, updates and deletes", () => {
    const s = new Store(types());
    const id = s.create({ type: "note", x: 10, y: 20, data: { text: "hi" } });
    const a = s.get<{ text: string }>(id)!;
    expect(a).toMatchObject({ type: "note", x: 10, y: 20, scale: 1, data: { text: "hi" } });
    expect(s.get(id)).toBe(a); // cached
    s.update(id, { x: 50, data: { text: "yo" } });
    const b = s.get<{ text: string }>(id)!;
    expect(b).not.toBe(a);
    expect(b.x).toBe(50);
    expect(b.data.text).toBe("yo");
    s.delete(id);
    expect(s.get(id)).toBeUndefined();
  });

  it("validates data with the type's schema", () => {
    const strict = defineItemType<{ n: number }, null>({
      type: "num",
      version: 1,
      schema: {
        "~standard": {
          version: 1,
          vendor: "test",
          validate: (v) =>
            typeof (v as { n?: unknown }).n === "number"
              ? { value: v as { n: number } }
              : { issues: [{ message: "n must be a number" }] },
        },
      },
      create: (init) => init as { n: number },
      bounds: (it) => ({ x: it.x, y: it.y, w: 1, h: 1 }),
      render: null,
    });
    const s = new Store(new Map([["num", strict as AnyItemType]]));
    expect(() => s.create({ type: "num", data: {} })).toThrow(/n must be a number/);
    expect(s.create({ type: "num", data: { n: 1 } })).toBeTruthy();
  });

  it("indexes bounds for queries", () => {
    const s = new Store(types());
    const near = s.create({ type: "note", x: 0, y: 0 });
    const far = s.create({ type: "note", x: 5000, y: 5000 });
    expect(s.query({ x: -10, y: -10, w: 200, h: 200 })).toEqual([near]);
    s.update(far, { x: 50, y: 50 });
    expect(s.query({ x: -10, y: -10, w: 200, h: 200 }).sort()).toEqual([near, far].sort());
    s.delete(near);
    expect(s.query({ x: -10, y: -10, w: 200, h: 200 })).toEqual([far]);
    expect(s.contentBounds()).toEqual({ x: 50, y: 50, w: 100, h: 40 });
  });

  it("re-indexes when a measured size arrives", () => {
    const s = new Store(types());
    const id = s.create({ type: "note", x: 0, y: 0 });
    const t = new Map([
      [
        "note",
        {
          ...noteType,
          bounds: (it: { x: number; y: number }, m?: { w: number; h: number }) => ({
            x: it.x,
            y: it.y,
            w: m?.w ?? 10,
            h: m?.h ?? 10,
          }),
        } as AnyItemType,
      ],
    ]);
    const s2 = new Store(t, s.doc);
    expect(s2.query({ x: 400, y: 0, w: 10, h: 10 })).toEqual([]);
    s2.setMeasured(id, { w: 500, h: 20 });
    expect(s2.query({ x: 400, y: 0, w: 10, h: 10 })).toEqual([id]);
  });

  it("sorts by z and keeps new items on top", () => {
    const s = new Store(types());
    const a = s.create({ type: "note" });
    const b = s.create({ type: "note" });
    const c = s.create({ type: "note", z: "Zz" });
    expect(s.ids()).toEqual([c, a, b]);
  });

  it("reports change sets and whether they are local", () => {
    const s = new Store(types());
    const seen: { added: string[]; updated: string[]; removed: string[]; local: boolean }[] = [];
    s.events.on("change", (c) =>
      seen.push({
        added: [...c.added],
        updated: [...c.updated],
        removed: [...c.removed],
        local: c.local,
      }),
    );
    const id = s.create({ type: "note" });
    s.update(id, { x: 1 });
    s.delete(id);
    expect(seen).toEqual([
      { added: [id], updated: [], removed: [], local: true },
      { added: [], updated: [id], removed: [], local: true },
      { added: [], updated: [], removed: [id], local: true },
    ]);
    // remote
    const other = new Y.Doc();
    const s2 = new Store(types(), other);
    s2.create({ type: "note", id: "remote" });
    const remote: boolean[] = [];
    s.events.on("change", (c) => remote.push(c.local));
    Y.applyUpdate(s.doc, Y.encodeStateAsUpdate(other));
    expect(remote).toEqual([false]);
    expect(s.get("remote")).toBeDefined();
  });

  it("keeps unknown types untouched, unindexed, reported once", () => {
    const doc = new Y.Doc();
    const items = doc.getMap<Y.Map<unknown>>("items");
    for (const id of ["u1", "u2"]) {
      const y = new Y.Map<unknown>();
      y.set("type", "future");
      y.set("x", 0);
      y.set("y", 0);
      y.set("z", "a0");
      y.set("data", new Y.Map());
      items.set(id, y);
    }
    const s = new Store(types(), doc);
    const report = vi.fn();
    s.events.on("unknownType", report);
    // reported during construction already; a fresh store on the same doc reports again
    expect(s.query({ x: -10, y: -10, w: 100, h: 100 })).toEqual([]);
    expect(s.get("u1")?.type).toBe("future");
    const s2 = new Store(types(), doc);
    expect(s2.size).toBe(2);
    expect(report).not.toHaveBeenCalled();
  });

  it("migrates old item data once, outside undo", () => {
    const doc = new Y.Doc();
    const { lod: _lod, ...plainNote } = noteType;
    const v1 = defineItemType<{ text: string }, null>({ ...plainNote, render: null });
    new Store(new Map([["note", v1 as AnyItemType]]), doc).create({
      type: "note",
      id: "n",
      data: { text: "old" },
    });
    const v2 = defineItemType<{ body: string }, null>({
      type: "note",
      version: 2,
      schema: anyObject(),
      create: (i) => ({ body: i.body ?? "" }),
      migrate: (d) => ({ body: (d as { text: string }).text.toUpperCase() }),
      bounds: (it) => ({ x: it.x, y: it.y, w: 1, h: 1 }),
      render: null,
    });
    const s = new Store(new Map([["note", v2 as AnyItemType]]), doc);
    expect(s.get("n")?.data).toEqual({ body: "OLD" });
    expect(doc.getMap<Y.Map<unknown>>("items").get("n")?.get("v")).toBe(2);
  });
});

describe("snapshot identity", () => {
  it("keeps data identity when only geometry changes", () => {
    const s = new Store(types());
    const id = s.create({ type: "note", data: { text: "a" } });
    const a = s.get(id)!;
    s.update(id, { x: 5, y: 9, scale: 2 });
    const b = s.get(id)!;
    expect(b).not.toBe(a);
    expect(b.data).toBe(a.data);
    expect(b).toMatchObject({ x: 5, y: 9, scale: 2 });
    s.update(id, { data: { text: "b" } });
    expect(s.get(id)!.data).not.toBe(a.data);
    expect(s.get(id)!.data).toEqual({ text: "b" });
    s.update(id, { meta: { k: 1 } });
    expect(s.get(id)!.meta).toEqual({ k: 1 });
  });
});
