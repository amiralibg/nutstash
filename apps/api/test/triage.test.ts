import { findArea, items, projects, users } from "@nutstash/db";
import { and, desc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { cb } from "../src/bot/callbacks.js";
import { createTestBot } from "./harness.js";

const BASE = 7_200_000;
// Friday 4 Dec 2026, 10:00 UTC. Test users are in UTC.
const t = createTestBot({
  allowed: Array.from({ length: 20 }, (_, i) => BASE + i),
  now: () => new Date("2026-12-04T10:00:00Z"),
});
afterAll(() => t.close());

let me = BASE;
beforeEach(() => {
  me++;
  t.clear();
});

const userId = async (tgId: number) =>
  (await t.db.select().from(users).where(eq(users.telegramId, tgId)))[0]!.id;
const lastItem = async (tgId: number) =>
  (
    await t.db
      .select()
      .from(items)
      .where(eq(items.userId, await userId(tgId)))
      .orderBy(desc(items.id))
      .limit(1)
  )[0]!;

describe("capture hints", () => {
  it("applies hints, confirms explicit choices and shows them", async () => {
    await t.sendText(me, "fix flaky test #work +billing ~30m !low by monday 5pm");
    const uid = await userId(me);
    const item = await lastItem(me);
    const work = (await findArea(t.db, uid, "Work"))!;
    const [billing] = await t.db
      .select()
      .from(projects)
      .where(and(eq(projects.userId, uid), eq(projects.name, "billing")));

    expect(item).toMatchObject({
      title: "fix flaky test",
      areaId: work.id,
      projectId: billing!.id,
      estimateMin: 30,
      energy: "low",
      dueKind: "deadline",
      confirmed: true,
    });
    expect(billing!.areaId).toBe(work.id);
    const text = t.lastCall("sendMessage")!.payload.text as string;
    expect(text).toContain("💼 Work · 📁 billing");
    expect(text).toContain("⏰ by Mon 7 Dec, 17:00 · ⏱ 30m · ⚡ low energy");
  });

  it("keeps unknown #tags as tags", async () => {
    await t.sendText(me, "read paper #someday");
    expect((await lastItem(me)).tags).toEqual(["someday"]);
  });

  it("+project alone puts the item in that project's area", async () => {
    await t.sendText(me, "spec #work +search");
    await t.sendText(me, "tune ranking +search");
    const item = await lastItem(me);
    const work = (await findArea(t.db, await userId(me), "Work"))!;
    expect(item.areaId).toBe(work.id);
  });
});

describe("learning from corrections", () => {
  it("guesses the area after the user filed similar items twice", async () => {
    const uid = await userId((await t.sendText(me, "hello"), me));
    const life = (await findArea(t.db, uid, "Life"))!;

    for (const text of ["buy groceries", "groceries for the weekend"]) {
      await t.sendText(me, text);
      await t.press(me, cb.setArea((await lastItem(me)).id, life.id));
    }
    await t.sendText(me, "groceries again");

    const item = await lastItem(me);
    expect(item).toMatchObject({ areaId: life.id, confirmed: false });
    expect(t.lastCall("sendMessage")!.payload.text).toContain("🏠 Life <i>(guessed)</i>");
  });
});
