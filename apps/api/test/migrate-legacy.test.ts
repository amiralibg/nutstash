import { areas, items, users } from "@wisp/db";
import type { LineRecord } from "@wisp/shared";
import { and, eq } from "drizzle-orm";
import pino from "pino";
import { afterAll, describe, expect, it } from "vitest";
import type * as Y from "yjs";
import { migrateAllUsers, migrateUser } from "../src/canvas/migrate-legacy.js";
import { CanvasService } from "../src/canvas/service.js";
import { createTestApi } from "./api-harness.js";

const ALLOWED = [8_700_001, 8_700_002];
const t = createTestApi(ALLOWED, new Date());
const canvas = new CanvasService(t.db, pino({ level: "silent" }));
afterAll(() => {
  canvas.close();
  return t.close();
});

async function seed(tg: number) {
  await t.login(tg);
  const [u] = await t.db.select().from(users).where(eq(users.telegramId, tg));
  const [inbox] = await t.db
    .select()
    .from(areas)
    .where(and(eq(areas.userId, u!.id), eq(areas.name, "Inbox")));
  await t.db.insert(items).values([
    {
      userId: u!.id,
      rawText: "renew passport",
      title: "renew passport",
      source: "telegram",
      status: "next",
      areaId: inbox!.id,
    },
    {
      userId: u!.id,
      rawText: "old",
      title: "old done thing",
      source: "telegram",
      status: "done",
      areaId: inbox!.id,
      doneAt: new Date(Date.now() - 30 * 864e5),
    },
  ]);
  return u!.id;
}

const texts = (doc: Y.Doc) =>
  [...doc.getMap<Y.Map<unknown>>("items").values()]
    .filter((y) => y.get("type") === "text")
    .flatMap((y) =>
      ((y.get("data") as Y.Map<unknown>).get("lines") as LineRecord[]).map((l) => l.text),
    );

describe("v0.2.0 migration", () => {
  it("lays out open items, marks the user, and runs only once", async () => {
    const id = await seed(ALLOWED[0]!);
    expect(await migrateAllUsers(t.db, canvas, pino({ level: "silent" }))).toBeGreaterThan(0);
    const doc = await canvas.doc(await canvas.docIdFor(id));
    expect(texts(doc)).toEqual(expect.arrayContaining(["# Inbox", "[ ] renew passport"]));
    expect(texts(doc)).not.toContain("[x] old done thing");
    const loops = [...doc.getMap<Y.Map<unknown>>("items").values()].filter(
      (y) => (y.get("meta") as Y.Map<unknown>).get("loop") === true,
    );
    expect(loops.length).toBeGreaterThanOrEqual(5); // one per default area
    const [u] = await t.db.select().from(users).where(eq(users.id, id));
    expect(u!.canvasMigratedAt).not.toBeNull();
    const count = doc.getMap("items").size;
    await migrateAllUsers(t.db, canvas, pino({ level: "silent" }));
    expect(doc.getMap("items").size).toBe(count);
  });

  it("doesn't double what the browser preview already imported", async () => {
    const id = await seed(ALLOWED[1]!);
    await migrateUser(t.db, canvas, id); // as if the preview imported and synced
    const doc = await canvas.doc(await canvas.docIdFor(id));
    const count = doc.getMap("items").size;
    await t.db.update(users).set({ canvasMigratedAt: null }).where(eq(users.id, id));
    await migrateUser(t.db, canvas, id);
    expect(doc.getMap("items").size).toBe(count);
  });
});
