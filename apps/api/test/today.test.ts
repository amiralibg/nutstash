import { getDayPlan, items, users } from "@nutstash/db";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { nowCb, planCb } from "../src/bot/callbacks.js";
import { createTestBot } from "./harness.js";

const BASE = 7_600_000;
const clock = new Date("2026-12-04T10:00:00Z");
const t = createTestBot({
  allowed: Array.from({ length: 20 }, (_, i) => BASE + i),
  now: () => clock,
});
afterAll(() => t.close());

let me = BASE;
beforeEach(() => {
  me++;
  t.clear();
});

const userId = async (tgId: number) =>
  (await t.db.select().from(users).where(eq(users.telegramId, tgId)))[0]!.id;
const itemsOf = async (tgId: number) =>
  t.db
    .select()
    .from(items)
    .where(eq(items.userId, await userId(tgId)))
    .orderBy(asc(items.id));
const last = () =>
  t.calls.filter((c) => ["sendMessage", "editMessageText"].includes(c.method)).at(-1)!.payload;
const capture = async (...texts: string[]) => {
  for (const text of texts) await t.sendText(me, text);
};

describe("/today", () => {
  it("plans the day on first use and shows three tasks", async () => {
    await capture("a", "b", "c", "d");
    await t.sendText(me, "/today");
    const plan = await getDayPlan(t.db, await userId(me), "2026-12-04");
    expect(plan!.itemIds).toHaveLength(3);
    expect(last().text).toContain("📋 <b>Today</b>");
    expect(last().text).toMatch(/1\. a[\s\S]*2\. b[\s\S]*3\. c/);
  });

  it("shows done picks as wins and keeps them when re-planning", async () => {
    await capture("a", "b", "c", "d");
    await t.sendText(me, "/today");
    const [a] = await itemsOf(me);
    await t.press(me, nowCb.done(a!.id));
    await t.sendText(me, "/plan");

    const plan = await getDayPlan(t.db, await userId(me), "2026-12-04");
    expect(plan!.itemIds[0]).toBe(a!.id);
    expect(plan!.itemIds).toHaveLength(3);
    expect(last().text).toContain("✅ <s>a</s>");
  });

  it("celebrates when everything planned is done", async () => {
    await capture("only one");
    await t.sendText(me, "/today");
    const [item] = await itemsOf(me);
    await t.press(me, nowCb.done(item!.id));
    await t.sendText(me, "/today");
    expect(last().text).toContain("All done for today");
  });
});

describe("/plan", () => {
  it("swaps one pick for the next best task", async () => {
    await capture("a", "b", "c", "d");
    await t.sendText(me, "/plan");
    const [a, , , d] = await itemsOf(me);
    await t.press(me, planCb.swap(a!.id));
    const plan = await getDayPlan(t.db, await userId(me), "2026-12-04");
    expect(plan!.itemIds[0]).toBe(d!.id);
    expect(plan!.itemIds).not.toContain(a!.id);
  });

  it("handles ten picks with swap buttons in phone-sized rows", async () => {
    await capture(...Array.from({ length: 12 }, (_, i) => `task ${i + 1}`));
    await t.db.update(users).set({ dailyPicks: 10 }).where(eq(users.telegramId, me));
    await t.sendText(me, "/plan");

    const plan = await getDayPlan(t.db, await userId(me), "2026-12-04");
    expect(plan!.itemIds).toHaveLength(10);
    expect(last().text).toContain("10. task 10");
    const rows = (last().reply_markup as { inline_keyboard: { text: string }[][] }).inline_keyboard;
    expect(rows.slice(0, 2).map((r) => r.map((b) => b.text))).toEqual([
      ["🔄 1", "🔄 2", "🔄 3", "🔄 4", "🔄 5"],
      ["🔄 6", "🔄 7", "🔄 8", "🔄 9", "🔄 10"],
    ]);
  });

  it("energy re-plans around what fits", async () => {
    await capture("deep refactor !high", "reply to email !low", "x", "y");
    await t.sendText(me, "/plan");
    await t.press(me, planCb.energy("low"));
    const plan = await getDayPlan(t.db, await userId(me), "2026-12-04");
    const [hard, easy] = await itemsOf(me);
    expect(plan).toMatchObject({ energy: "low" });
    expect(plan!.itemIds[0]).toBe(easy!.id);
    expect(plan!.itemIds).not.toContain(hard!.id);
  });

  it("Let's go turns the plan into today's list and shows the first task", async () => {
    await capture("a", "b");
    await t.sendText(me, "/plan");
    await t.press(me, planCb.go());
    expect(t.lastCall("editMessageText")!.payload.text).toContain("📋 <b>Today</b>");
    expect(t.lastCall("sendMessage")!.payload.text).toContain("👉 <b>a</b>");
  });
});
