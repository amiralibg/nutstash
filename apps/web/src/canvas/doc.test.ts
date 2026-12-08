import { DAY } from "@wisp/shared";
import type { ItemSnapshot } from "@wisp/canvas-core";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { ARCHIVE_DAYS, WispDoc } from "./doc.js";

const item = (id: string): ItemSnapshot =>
  ({
    id,
    type: "text",
    x: 0,
    y: 0,
    w: 100,
    h: 20,
    rotation: 0,
    scale: 1,
    z: "a0",
    data: { lines: [{ id: "l", text: id }] },
    meta: {},
  }) as unknown as ItemSnapshot;

describe("the archive", () => {
  it("purges Let go after 30 days but keeps what was archived", () => {
    const wisp = new WispDoc(new Y.Doc());
    wisp.archiveItems([item("gone")], 0);
    wisp.archiveItems([item("kept")], 0, true);
    wisp.purgeArchive((ARCHIVE_DAYS + 1) * DAY);
    expect([...wisp.archive.keys()]).toEqual(["kept"]);
    expect(wisp.archive.get("kept")!.kept).toBe(true);
  });

  it("archives (keeps) an item marked before its delete, once", () => {
    const wisp = new WispDoc(new Y.Doc());
    wisp.keepOnDelete(["a"]);
    wisp.archiveItems([item("a"), item("b")], 0);
    expect(wisp.archive.get("a")!.kept).toBe(true);
    expect(wisp.archive.get("b")!.kept).toBeUndefined();
    // The mark is used up: a later plain delete is a Let go again.
    wisp.archiveItems([item("a")], 1);
    expect(wisp.archive.get("a")!.kept).toBeUndefined();
  });

  it("deletes an entry for good", () => {
    const wisp = new WispDoc(new Y.Doc());
    wisp.archiveItems([item("x")], 0, true);
    wisp.forgetArchived("x");
    expect(wisp.archive.size).toBe(0);
  });
});
