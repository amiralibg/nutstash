import { users } from "@wisp/db";
import type { LineRecord } from "@wisp/shared";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import type * as Y from "yjs";
import { CanvasService } from "../src/canvas/service.js";
import { createTestApi } from "./api-harness.js";
import pino from "pino";

const ALLOWED = [8_800_001, 8_800_002];
const t = createTestApi(ALLOWED, new Date("2026-12-04T10:00:00Z"), { canvas: true });
afterAll(async () => {
  await t.close();
});

async function item(tg: number, id: string) {
  const [u] = await t.db.select().from(users).where(eq(users.telegramId, tg));
  // A fresh service each time: one keeps its documents in memory, and the API's own writes
  // would not reach that copy.
  const fresh = new CanvasService(t.db, pino({ level: "silent" }));
  try {
    const doc = await fresh.doc(await fresh.docIdFor(u!.id));
    return doc.getMap<Y.Map<unknown>>("items").get(id);
  } finally {
    fresh.close();
  }
}
const linesOf = (y: Y.Map<unknown> | undefined) =>
  ((y?.get("data") as Y.Map<unknown>).get("lines") as LineRecord[]).map((l) => l.text);

describe("POST /api/capture", () => {
  it("puts shared text in the Inbox, joins a burst, and reads @time as a task", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    const a = await t.call(cookie, "POST", "/capture", {
      kind: "text",
      text: "call the bank @3pm",
    });
    expect(a.body).toMatchObject({ task: true, merged: false, onlyMemory: false });
    const b = await t.call(cookie, "POST", "/capture", { kind: "text", text: "oat milk" });
    expect(b.body).toMatchObject({ itemId: a.body.itemId, merged: true });
    expect(linesOf(await item(ALLOWED[0]!, a.body.itemId))).toEqual([
      "[ ] call the bank @3pm",
      "oat milk",
    ]);
    // Another source isn't a burst: it goes on top of the same Inbox list.
    const c = await t.call(cookie, "POST", "/capture", {
      kind: "text",
      text: "from the desktop",
      source: "desktop",
    });
    expect(c.body).toMatchObject({ itemId: a.body.itemId, merged: false });
    expect(linesOf(await item(ALLOWED[0]!, a.body.itemId))).toEqual([
      "from the desktop",
      "[ ] call the bank @3pm",
      "oat milk",
    ]);
  });

  it("places images by their blob keys and sends remember: to memory", async () => {
    const cookie = await t.login(ALLOWED[1]!);
    const img = await t.call(cookie, "POST", "/capture", {
      kind: "image",
      variants: [{ px: 256, key: "abcdefgh-1" }],
      w: 800,
      h: 600,
    });
    expect((await item(ALLOWED[1]!, img.body.itemId))?.get("type")).toBe("image");
    const mem = await t.call(cookie, "POST", "/capture", {
      kind: "text",
      text: "remember: shared links go to Inbox",
    });
    expect(mem.body).toMatchObject({ onlyMemory: true, remembered: ["shared links go to Inbox"] });
  });

  it("rejects empty or malformed captures and strangers", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    expect((await t.call(cookie, "POST", "/capture", { kind: "text", text: "  " })).status).toBe(
      400,
    );
    expect(
      (await t.call(cookie, "POST", "/capture", { kind: "image", variants: [], w: 1, h: 1 }))
        .status,
    ).toBe(400);
    expect((await t.call("", "POST", "/capture", { kind: "text", text: "x" })).status).toBe(401);
  });
});

describe("the desktop app's origin", () => {
  it("gets CORS answers for its preflights and requests, other origins don't", async () => {
    const pre = await t.app.request("/api/capture", {
      method: "OPTIONS",
      headers: {
        origin: "tauri://localhost",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type",
      },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-origin")).toBe("tauri://localhost");
    expect(pre.headers.get("access-control-allow-headers")).toMatch(/authorization/);
    const evil = await t.app.request("/api/me", { headers: { origin: "https://evil.example" } });
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });
});
