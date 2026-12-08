import { createHash, createHmac } from "node:crypto";
import { createDb, findArea, getItem, learnedWords, users } from "@nutstash/db";
import { eq } from "drizzle-orm";
import pino from "pino";
import { afterAll, describe, expect, inject, it, vi } from "vitest";
import { createApp } from "../src/app.js";

const TOKEN = "123456:TEST-token";
const ALLOWED = [8_200_001, 8_200_002];
const now = new Date("2026-12-04T10:00:00Z");
const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

const triageItem = vi.fn(async () => {});
const app = createApp({
  web: {
    db,
    logger: pino({ level: "silent" }),
    botToken: TOKEN,
    botUsername: "b",
    allowedTelegramIds: ALLOWED,
    defaultTimezone: "UTC",
    sessionSecret: "x".repeat(32),
    secureCookies: false,
    devLogin: false,
    aiProvider: null,
    jobs: { triageItem, dropUndo: vi.fn() },
    now: () => now,
  },
});

async function login(id: number) {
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
  const res = await app.request("/api/auth/widget", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...fields, hash }),
  });
  return res.headers.get("set-cookie")!.split(";")[0]!;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON in tests
const call = async <T = any>(cookie: string, method: string, path: string, body?: unknown) => {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { cookie, ...(body !== undefined && { "content-type": "application/json" }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as T };
};

describe("inbox", () => {
  it("captures from the web, lists unconfirmed items, and learns from filing", async () => {
    const cookie = await login(ALLOWED[0]!);
    const created = await call(cookie, "POST", "/items", { text: "buy groceries ~20m" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ title: "buy groceries", estimateMin: 20, source: "web" });
    expect(triageItem).toHaveBeenCalledWith({
      itemId: created.body.id,
      userId: expect.any(Number),
    });

    const inbox = await call(cookie, "GET", "/inbox");
    expect(inbox.body.items.map((i: { id: number }) => i.id)).toContain(created.body.id);
    expect(inbox.body.areas.map((a: { name: string }) => a.name)).toContain("Life");

    const life = inbox.body.areas.find((a: { name: string }) => a.name === "Life");
    const filed = await call(cookie, "PATCH", `/items/${created.body.id}`, { areaId: life.id });
    expect(filed.body).toMatchObject({ confirmed: true, area: { name: "Life" } });

    const [user] = await db.select().from(users).where(eq(users.telegramId, ALLOWED[0]!));
    expect(await learnedWords(db, user!.id, ["groceries"])).toHaveLength(1);
    expect((await call(cookie, "GET", "/inbox")).body.items).toHaveLength(0);
  });

  it("refuses another user's area", async () => {
    const mine = await login(ALLOWED[0]!);
    await login(ALLOWED[1]!);
    const [other] = await db.select().from(users).where(eq(users.telegramId, ALLOWED[1]!));
    const theirs = (await findArea(db, other!.id, "Work"))!;
    const item = await call(mine, "POST", "/items", { text: "x" });
    expect(
      (await call(mine, "PATCH", `/items/${item.body.id}`, { areaId: theirs.id })).status,
    ).toBe(400);
  });

  it("accept keeps the guess and marks it sorted", async () => {
    const cookie = await login(ALLOWED[0]!);
    const item = await call(cookie, "POST", "/items", { text: "renew passport" });
    await call(cookie, "POST", `/items/${item.body.id}/accept`);
    const [user] = await db.select().from(users).where(eq(users.telegramId, ALLOWED[0]!));
    expect((await getItem(db, user!.id, item.body.id))!.confirmed).toBe(true);
  });
});

describe("today", () => {
  it("plans on first look, swaps, and re-plans by energy", async () => {
    const cookie = await login(ALLOWED[1]!);
    for (const text of ["a", "b", "c", "d"]) await call(cookie, "POST", "/items", { text });
    const today = await call(cookie, "GET", "/today");
    expect(today.body.picks).toHaveLength(3);
    const first = today.body.picks[0].id;
    const swapped = await call(cookie, "POST", `/today/swap/${first}`);
    expect(swapped.body.picks.map((p: { id: number }) => p.id)).not.toContain(first);
    const low = await call(cookie, "PUT", "/today/energy", { energy: "low" });
    expect(low.body.energy).toBe("low");
  });
});

describe("tasks screen", () => {
  it("lists open items, edits dates and first steps, and finishes them", async () => {
    const cookie = await login(ALLOWED[0]!);
    const item = await call(cookie, "POST", "/items", { text: "book the train tickets" });
    const id = item.body.id;

    const open = await call(cookie, "GET", "/items");
    expect(open.body.items.map((i: { id: number }) => i.id)).toContain(id);
    expect(open.body.areas.length).toBeGreaterThan(0);

    const edited = await call(cookie, "PATCH", `/items/${id}`, {
      title: "Book train tickets to Berlin",
      firstStep: "Open the DB app",
      dueAt: "2026-12-10T09:00:00.000Z",
    });
    expect(edited.body).toMatchObject({
      title: "Book train tickets to Berlin",
      firstStep: "Open the DB app",
      dueAt: "2026-12-10T09:00:00.000Z",
      dueKind: "soft",
    });
    const cleared = await call(cookie, "PATCH", `/items/${id}`, { dueAt: null, firstStep: "" });
    expect(cleared.body).toMatchObject({ dueAt: null, dueKind: null, firstStep: null });

    await call(cookie, "POST", `/items/${id}/done`);
    const done = await call(cookie, "GET", "/items?view=done");
    expect(done.body.items[0]).toMatchObject({ id, status: "done" });
    expect(
      (await call(cookie, "GET", "/items")).body.items.map((i: { id: number }) => i.id),
    ).not.toContain(id);

    const reopened = await call(cookie, "POST", `/items/${id}/reopen`);
    expect(reopened.body).toMatchObject({ status: "next", doneAt: null });
  });

  it("deletes only the user's own items", async () => {
    const mine = await login(ALLOWED[0]!);
    const theirs = await login(ALLOWED[1]!);
    const item = await call(mine, "POST", "/items", { text: "typo item" });
    expect((await call(theirs, "DELETE", `/items/${item.body.id}`)).status).toBe(404);
    expect((await call(mine, "DELETE", `/items/${item.body.id}`)).status).toBe(200);
    expect((await call(mine, "DELETE", `/items/${item.body.id}`)).status).toBe(404);
  });
});

describe("notes and archive", () => {
  const ids = (list: { items: Array<{ id: number }> }) => list.items.map((i) => i.id);

  it("turns a task into a note, which leaves the task list and today", async () => {
    const cookie = await login(ALLOWED[1]!);
    const task = await call(cookie, "POST", "/items", { text: "idea: a garden on the roof" });
    expect(task.body).toMatchObject({ kind: "task", archivedAt: null });

    const note = await call(cookie, "PATCH", `/items/${task.body.id}`, {
      kind: "note",
      notes: "  tomatoes, basil  ",
    });
    expect(note.body).toMatchObject({ kind: "note", notes: "tomatoes, basil" });
    expect(ids((await call(cookie, "GET", "/items")).body)).not.toContain(task.body.id);
    expect(ids((await call(cookie, "GET", "/items?view=notes")).body)).toContain(task.body.id);
    const picks = (await call(cookie, "POST", "/today/plan")).body.picks as Array<{ id: number }>;
    expect(picks.map((p) => p.id)).not.toContain(task.body.id);
  });

  it("captures a note directly from the web", async () => {
    const cookie = await login(ALLOWED[1]!);
    const note = await call(cookie, "POST", "/items", { text: "book list", kind: "note" });
    expect(note.status).toBe(201);
    expect(note.body.kind).toBe("note");
  });

  it("archives and restores an item, for its owner only", async () => {
    const mine = await login(ALLOWED[0]!);
    const theirs = await login(ALLOWED[1]!);
    const task = await call(mine, "POST", "/items", { text: "old plan" });

    expect((await call(theirs, "POST", `/items/${task.body.id}/archive`)).status).toBe(404);
    const archived = await call(mine, "POST", `/items/${task.body.id}/archive`);
    expect(archived.body.archivedAt).toBe(now.toISOString());
    expect(ids((await call(mine, "GET", "/items")).body)).not.toContain(task.body.id);
    expect(ids((await call(mine, "GET", "/items?view=archived")).body)).toContain(task.body.id);

    const restored = await call(mine, "POST", `/items/${task.body.id}/unarchive`);
    expect(restored.body).toMatchObject({ archivedAt: null, status: task.body.status });
    expect(ids((await call(mine, "GET", "/items")).body)).toContain(task.body.id);
  });
});
