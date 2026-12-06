import { createHash, createHmac } from "node:crypto";
import { createDb, items, users } from "@wisp/db";
import { desc, eq } from "drizzle-orm";
import pino from "pino";
import { afterAll, describe, expect, inject, it } from "vitest";
import { createApp } from "../src/app.js";

const TOKEN = "123456:TEST-token";
const ALLOWED = [8_100_001, 8_100_002, 8_100_003];
const now = new Date("2026-12-04T10:00:00Z");
const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

const deps = {
  db,
  logger: pino({ level: "silent" }),
  botToken: TOKEN,
  botUsername: "wisp_test_bot",
  allowedTelegramIds: ALLOWED,
  defaultTimezone: "UTC",
  sessionSecret: "x".repeat(32),
  secureCookies: true,
  devLogin: false,
  aiProvider: null,
  now: () => now,
};
const app = createApp({ web: deps });

function widget(id: number) {
  const fields: Record<string, string | number> = {
    id,
    first_name: "Sam",
    auth_date: Math.floor(now.getTime() / 1000),
  };
  const dcs = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const hash = createHmac("sha256", createHash("sha256").update(TOKEN).digest())
    .update(dcs)
    .digest("hex");
  return { ...fields, hash };
}

const post = (path: string, body: unknown, cookie?: string) =>
  app.request(`/api${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie && { cookie }) },
    body: JSON.stringify(body),
  });
const get = (path: string, cookie?: string) =>
  app.request(`/api${path}`, cookie ? { headers: { cookie } } : {});

async function login(id: number) {
  const res = await post("/auth/widget", widget(id));
  expect(res.status).toBe(200);
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

describe("auth", () => {
  it("serves public config without a session", async () => {
    expect(await (await get("/config")).json()).toEqual({
      botUsername: "wisp_test_bot",
      devLogin: false,
      ownerLogin: false,
    });
  });

  it("issues an httpOnly, secure, lax session cookie for a valid login", async () => {
    const res = await post("/auth/widget", widget(ALLOWED[0]!));
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^ns_session=/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("refuses forged data and strangers", async () => {
    expect((await post("/auth/widget", { ...widget(ALLOWED[0]!), first_name: "Eve" })).status).toBe(
      401,
    );
    expect((await post("/auth/widget", widget(999))).status).toBe(403);
    expect((await post("/auth/mini-app", { initData: "user=1&hash=00" })).status).toBe(401);
  });

  it("keeps the dev login closed unless enabled", async () => {
    expect((await post("/auth/dev", {})).status).toBe(404);
  });

  it("requires a session for user data", async () => {
    expect((await get("/me")).status).toBe(401);
    expect((await get("/now", "ns_session=garbage")).status).toBe(401);
  });

  it("returns the signed-in user", async () => {
    const cookie = await login(ALLOWED[1]!);
    expect(await (await get("/me", cookie)).json()).toMatchObject({
      telegramId: ALLOWED[1],
      morningAt: "09:00",
      aiProvider: null,
    });
  });
});

describe("now", () => {
  it("shows one task and completes it", async () => {
    const cookie = await login(ALLOWED[2]!);
    const [user] = await db.select().from(users).where(eq(users.telegramId, ALLOWED[2]!));
    await db
      .insert(items)
      .values({ userId: user!.id, rawText: "water plants", title: "water plants", source: "web" });
    const [item] = await db
      .select()
      .from(items)
      .where(eq(items.userId, user!.id))
      .orderBy(desc(items.id));

    const now = await (await get("/now", cookie)).json();
    expect(now).toMatchObject({
      task: { id: item!.id, title: "water plants" },
      reasons: ["fresh"],
    });

    const done = await post(`/items/${item!.id}/done`, {}, cookie);
    expect(await done.json()).toMatchObject({ task: { status: "done" }, parentDone: false });
    expect(((await (await get("/now", cookie)).json()) as { task: unknown }).task).toBeNull();
  });

  it("cannot act on another user's item", async () => {
    const mine = await login(ALLOWED[0]!);
    const [other] = await db.select().from(users).where(eq(users.telegramId, ALLOWED[2]!));
    const [item] = await db
      .insert(items)
      .values({ userId: other!.id, rawText: "theirs", title: "theirs", source: "web" })
      .returning();
    expect((await post(`/items/${item!.id}/done`, {}, mine)).status).toBe(404);
  });
});
