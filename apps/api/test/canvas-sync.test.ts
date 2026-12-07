import { afterAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import pino from "pino";
import { createDb, reminders, memoryEntries, canvasDocs, canvasUpdates, users } from "@wisp/db";
import { eq } from "drizzle-orm";
import { inject } from "vitest";
import { createTestApi } from "./api-harness.js";
import { CanvasService } from "../src/canvas/service.js";

const ALLOWED = [8_500_001, 8_500_002];
const t = createTestApi(ALLOWED, new Date(), { canvas: true });
afterAll(() => t.close());

/**
 * Signs in and marks the user as already on the canvas, so migrate-legacy.test's
 * migrateAllUsers (same database, running in parallel) never appends to these docs.
 */
async function signIn(tg: number): Promise<string> {
  const cookie = await t.login(tg);
  await t.db.update(users).set({ canvasMigratedAt: new Date() }).where(eq(users.telegramId, tg));
  return cookie;
}

async function raw(cookie: string, method: string, path: string, body?: Uint8Array) {
  const res = await t.app.request(`/api${path}`, {
    method,
    headers: {
      cookie,
      ...(body && { "content-type": "application/octet-stream", "x-client-id": "test" }),
    },
    ...(body && { body }),
  });
  return res;
}

function textItem(doc: Y.Doc, id: string, text: string, due: number | null) {
  doc.transact(() => {
    const y = new Y.Map<unknown>();
    const data = new Y.Map<unknown>();
    data.set("lines", [{ id: `${id}-l`, text, created: 1, touched: 1, due }]);
    y.set("type", "text");
    y.set("x", 0);
    y.set("y", 0);
    y.set("z", "a0");
    y.set("data", data);
    y.set("meta", new Y.Map());
    doc.getMap<Y.Map<unknown>>("items").set(id, y);
  });
}

describe("canvas sync", () => {
  it("creates one canvas per user and round-trips updates between clients", async () => {
    const cookie = await signIn(ALLOWED[0]!);
    const { id } = (await t.call(cookie, "GET", "/canvas")).body as { id: string };
    expect((await t.call(cookie, "GET", "/canvas")).body.id).toBe(id);

    const a = new Y.Doc();
    textItem(a, "one", "[ ] pay rent @9am", Date.now() + 3600_000);
    const res = await raw(cookie, "POST", `/canvas/${id}/updates`, Y.encodeStateAsUpdate(a));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { seq: number }).seq).toBe(1);

    // A second client with nothing gets everything.
    const b = new Y.Doc();
    const full = await raw(cookie, "GET", `/canvas/${id}`);
    expect(full.headers.get("x-canvas-seq")).toBe("1");
    Y.applyUpdate(b, new Uint8Array(await full.arrayBuffer()));
    expect(b.getMap("items").has("one")).toBe(true);

    // ...and only the difference once it is in sync.
    textItem(a, "two", "note", null);
    await raw(
      cookie,
      "POST",
      `/canvas/${id}/updates`,
      Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)),
    );
    const sv = Buffer.from(Y.encodeStateVector(b)).toString("base64");
    const diff = new Uint8Array(
      await (
        await raw(cookie, "GET", `/canvas/${id}?since=${encodeURIComponent(sv)}`)
      ).arrayBuffer(),
    );
    expect(diff.byteLength).toBeLessThan(Y.encodeStateAsUpdate(a).byteLength);
    Y.applyUpdate(b, diff);
    expect([...b.getMap("items").keys()].sort()).toEqual(["one", "two"]);
  });

  it("rejects garbage and other users' canvases", async () => {
    const mine = await signIn(ALLOWED[0]!);
    const theirs = await signIn(ALLOWED[1]!);
    const { id } = (await t.call(mine, "GET", "/canvas")).body as { id: string };
    expect(
      (await raw(mine, "POST", `/canvas/${id}/updates`, new Uint8Array([1, 2, 3, 250, 251])))
        .status,
    ).toBe(400);
    expect((await raw(theirs, "GET", `/canvas/${id}`)).status).toBe(404);
    expect(
      (await raw(theirs, "POST", `/canvas/${id}/updates`, Y.encodeStateAsUpdate(new Y.Doc())))
        .status,
    ).toBe(404);
  });
});

describe("CanvasService", () => {
  const { db, pool } = createDb(inject("databaseUrl"));
  const svc = new CanvasService(db, pino({ level: "silent" }), {
    reminderDelayMs: 10,
    snapshotDelayMs: 10,
  });
  afterAll(async () => {
    svc.close();
    await pool.end();
  });

  it("compacts, derives reminders and memory, and broadcasts", async () => {
    const cookie = await signIn(ALLOWED[1]!);
    const { id } = (await t.call(cookie, "GET", "/canvas")).body as { id: string };
    const [owner] = await db
      .select({ userId: canvasDocs.userId })
      .from(canvasDocs)
      .where(eq(canvasDocs.id, id));
    const seen: number[] = [];
    const off = svc.subscribe(id, (e) => seen.push(e.seq));
    const client = new Y.Doc();
    const due = Date.now() + 7200_000;
    textItem(client, "rent", "[ ] pay rent @tomorrow", due);
    client.getArray("memory").push([{ id: "m1", text: "I work best before noon", at: 1 }]);
    await svc.append(id, Y.encodeStateAsUpdate(client));
    for (let i = 0; i < 3; i++) {
      const before = Y.encodeStateVector(client);
      client.getMap("wisp").set("n", i);
      await svc.append(id, Y.encodeStateAsUpdate(client, before));
    }
    expect(seen.length).toBe(4);
    off();
    await svc.compact(id);
    const left = await db.select().from(canvasUpdates).where(eq(canvasUpdates.docId, id));
    expect(left).toHaveLength(0);
    // A fresh service loads the compacted state.
    const fresh = new CanvasService(db, pino({ level: "silent" }));
    expect((await fresh.doc(id)).getMap("wisp").get("n")).toBe(2);
    fresh.close();

    await svc.derive(id);
    const r = await db.select().from(reminders).where(eq(reminders.userId, owner!.userId));
    expect(r).toMatchObject([
      { itemId: "rent", lineId: "rent-l", label: "pay rent", isTask: true },
    ]);
    const m = await db.select().from(memoryEntries).where(eq(memoryEntries.userId, owner!.userId));
    expect(m.map((x) => x.text)).toEqual(["I work best before noon"]);

    const lines = await svc.change(id, (doc) =>
      doc.getArray("memory").push([{ id: "m2", text: "tea", at: 2 }]),
    );
    expect(lines).toBe(5);
    await svc.writeSnapshot(id);
    const [snap] = await db
      .select({ json: canvasDocs.snapshotJson })
      .from(canvasDocs)
      .where(eq(canvasDocs.id, id));
    expect((snap!.json as { memory: unknown[] }).memory).toHaveLength(2);
  });
});
