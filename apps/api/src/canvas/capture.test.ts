import { at, parseLine, type LineRecord } from "@wisp/shared";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  captureInto,
  findInbox,
  makeTask,
  readsLikeTask,
  snoozeLine,
  tickLine,
  undoCapture,
} from "./capture.js";

const TZ = "UTC";
const NOW = at(TZ, "2026-12-09", 10);
const opts = { now: NOW, timeZone: TZ };
const items = (d: Y.Doc) => d.getMap<Y.Map<unknown>>("items");
const lines = (d: Y.Doc, id: string) =>
  (items(d).get(id)!.get("data") as Y.Map<unknown>).get("lines") as LineRecord[];
const texts = (d: Y.Doc, id: string) => lines(d, id).map((l) => l.text);

describe("captureInto", () => {
  it("creates the Inbox loop on an empty canvas and lands the capture under it", () => {
    const d = new Y.Doc();
    const r = captureInto(d, { kind: "text", text: "buy oat milk", source: "tg:1" }, opts);
    const inbox = findInbox(d)!;
    expect(inbox).toBeTruthy();
    const loop = [...items(d).values()].find(
      (y) => (y.get("meta") as Y.Map<unknown>).get("loop") === true,
    );
    expect(loop).toBeTruthy();
    const block = items(d).get(r.itemId)!;
    expect(block.get("x")).toBe(inbox.x);
    expect(Number(block.get("y"))).toBe(inbox.y + 80);
    expect(texts(d, r.itemId)).toEqual(["buy oat milk"]);
    expect(r).toMatchObject({ merged: false, task: false, onlyMemory: false });
  });

  it("puts the newest capture on top and pushes older ones down", () => {
    const d = new Y.Doc();
    const a = captureInto(d, { kind: "text", text: "first", source: "tg:1" }, opts);
    const b = captureInto(
      d,
      { kind: "text", text: "second\nmore", source: "tg:1" },
      { ...opts, now: NOW + 10 * 60_000 },
    );
    const ya = Number(items(d).get(a.itemId)!.get("y"));
    const yb = Number(items(d).get(b.itemId)!.get("y"));
    expect(yb).toBeLessThan(ya);
  });

  it("joins a burst within two minutes from the same source", () => {
    const d = new Y.Doc();
    const a = captureInto(d, { kind: "text", text: "one", source: "tg:1" }, opts);
    const b = captureInto(
      d,
      { kind: "text", text: "two", source: "tg:1" },
      { ...opts, now: NOW + 60_000 },
    );
    expect(b).toMatchObject({ itemId: a.itemId, merged: true });
    expect(texts(d, a.itemId)).toEqual(["one", "two"]);
    const c = captureInto(
      d,
      { kind: "text", text: "three", source: "tg:2" },
      { ...opts, now: NOW + 90_000 },
    );
    expect(c.merged).toBe(false);
  });

  it("turns '@time' captures that read like tasks into tasks, and keeps remember: in memory", () => {
    const d = new Y.Doc();
    const r = captureInto(
      d,
      { kind: "text", text: "call the bank @3pm\nremember: banks close at 4", source: "x" },
      opts,
    );
    expect(r.task).toBe(true);
    expect(texts(d, r.itemId)).toEqual(["[ ] call the bank @3pm"]);
    expect(lines(d, r.itemId)[0]!.due).toBe(at(TZ, "2026-12-09", 15));
    expect(r.remembered).toEqual(["banks close at 4"]);
    expect(d.getArray("memory").length).toBe(1);
    const only = captureInto(
      d,
      { kind: "text", text: "remember: tea, not coffee", source: "x" },
      opts,
    );
    expect(only.onlyMemory).toBe(true);
    expect(readsLikeTask("is this a question @3pm?", TZ, NOW)).toBe(false);
    expect(readsLikeTask("lunch thoughts @someday", TZ, NOW)).toBe(false);
  });

  it("places photos with their caption below, and voice and links as their own items", () => {
    const d = new Y.Doc();
    const img = captureInto(
      d,
      {
        kind: "image",
        variants: [{ px: 256, key: "k1" }],
        w: 800,
        h: 600,
        caption: "the whiteboard",
        source: "s",
      },
      opts,
    );
    expect(items(d).get(img.itemId)!.get("type")).toBe("image");
    const caption = [...items(d).values()].find(
      (y) => (y.get("meta") as Y.Map<unknown>).get("captionOf") === img.itemId,
    );
    expect(caption).toBeTruthy();
    const v = captureInto(
      d,
      { kind: "voice", key: "k2", mime: "audio/ogg", seconds: 12, caption: "", source: "s" },
      opts,
    );
    expect(items(d).get(v.itemId)!.get("type")).toBe("voice");
    const l = captureInto(
      d,
      {
        kind: "link",
        url: "https://example.com",
        title: "Example",
        description: "",
        site: "example.com",
        image: null,
        source: "s",
      },
      opts,
    );
    expect((items(d).get(l.itemId)!.get("data") as Y.Map<unknown>).get("url")).toBe(
      "https://example.com",
    );
  });
});

describe("actions on captures", () => {
  it("undo removes just the lines of a merged capture, or the whole block", () => {
    const d = new Y.Doc();
    const a = captureInto(d, { kind: "text", text: "one", source: "s" }, opts);
    const b = captureInto(d, { kind: "text", text: "two", source: "s" }, opts);
    undoCapture(d, b);
    expect(texts(d, a.itemId)).toEqual(["one"]);
    undoCapture(d, a);
    expect(items(d).has(a.itemId)).toBe(false);
  });

  it("make it a task, tick and snooze keep line ids", () => {
    const d = new Y.Doc();
    const r = captureInto(d, { kind: "text", text: "renew passport", source: "s" }, opts);
    makeTask(d, r, opts);
    expect(texts(d, r.itemId)).toEqual(["[ ] renew passport"]);
    const id = lines(d, r.itemId)[0]!.id;
    expect(id).toBe(r.lineIds[0]);
    expect(snoozeLine(d, r.itemId, id, NOW)).toBe(true);
    expect(lines(d, r.itemId)[0]!).toMatchObject({ postpones: 1, snoozeUntil: NOW + 3600_000 });
    expect(tickLine(d, r.itemId, id, opts)).toBe("done");
    expect(parseLine(texts(d, r.itemId)[0]!).done).toBe(true);
    expect(tickLine(d, r.itemId, id, opts)).toBe("already");
    expect(tickLine(d, "nope", id, opts)).toBe("gone");
  });
});
