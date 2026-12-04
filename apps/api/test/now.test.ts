import { getDayPlan, getItem, items, users } from "@nutstash/db";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { nowCb } from "../src/bot/callbacks.js";
import { snoozeUntil } from "../src/services/now.js";
import { createTestBot } from "./harness.js";

const BASE = 7_400_000;
let clock = new Date("2026-12-04T10:00:00Z");
const t = createTestBot({
  allowed: Array.from({ length: 30 }, (_, i) => BASE + i),
  now: () => clock,
});
afterAll(() => t.close());

let me = BASE;
beforeEach(() => {
  me++;
  clock = new Date("2026-12-04T10:00:00Z");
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
const lastText = () => {
  const call = t.calls.filter((c) => ["sendMessage", "editMessageText"].includes(c.method)).at(-1)!;
  return call.payload.text as string;
};
const lastButtons = () => {
  const call = t.calls.filter((c) => c.payload.reply_markup).at(-1);
  return JSON.stringify(call?.payload.reply_markup ?? {});
};

describe("/now", () => {
  it("shows a calm empty state", async () => {
    await t.sendText(me, "/now");
    expect(lastText()).toContain("Nothing waiting right now");
  });

  it("shows one task with its reason and the four buttons", async () => {
    await t.sendText(me, "pay rent by tomorrow");
    await t.sendText(me, "read a book");
    await t.sendText(me, "/now");

    const [rent] = await itemsOf(me);
    expect(lastText()).toContain("👉 <b>pay rent</b>");
    expect(lastText()).toContain("<i>Due soon</i>");
    const buttons = lastButtons();
    for (const data of [nowCb.done, nowCb.skip, nowCb.tooBig, nowCb.snoozeMenu]) {
      expect(buttons).toContain(data(rent!.id));
    }
  });

  it("/now low records today's energy", async () => {
    await t.sendText(me, "x");
    await t.sendText(me, "/now low");
    expect(await getDayPlan(t.db, await userId(me), "2026-12-04")).toMatchObject({ energy: "low" });
  });
});

describe("task buttons", () => {
  it("Done celebrates and offers the next task", async () => {
    await t.sendText(me, "water plants");
    const [item] = await itemsOf(me);
    await t.press(me, nowCb.done(item!.id));

    expect((await getItem(t.db, item!.userId, item!.id))!.status).toBe("done");
    expect(lastText()).toMatch(/^✅/);
    expect(lastText()).toContain("<s>water plants</s>");
    expect(lastButtons()).toContain(nowCb.next());
  });

  it("Skip shows a different task", async () => {
    await t.sendText(me, "first");
    await t.sendText(me, "second");
    const [first, second] = await itemsOf(me);
    await t.press(me, nowCb.skip(first!.id));
    expect(lastText()).toContain(second!.title);
  });

  it("after three skips, offers a way out", async () => {
    await t.sendText(me, "dreaded task");
    const [item] = await itemsOf(me);
    for (let i = 0; i < 3; i++) await t.press(me, nowCb.skip(item!.id));
    expect(lastButtons()).toContain(nowCb.letGo(item!.id));
    expect(lastButtons()).toContain(nowCb.notThisWeek(item!.id));
    expect(lastButtons()).not.toContain(nowCb.skip(item!.id));
  });

  it("Snooze hides the task until it wakes up", async () => {
    await t.sendText(me, "call bank");
    const [item] = await itemsOf(me);
    await t.press(me, nowCb.snooze(item!.id, "1h"));
    expect(lastText()).toContain("Nothing waiting");
    clock = new Date("2026-12-04T11:00:01Z");
    await t.sendText(me, "/now");
    expect(lastText()).toContain("call bank");
  });

  it("Too big asks for steps and turns each line into a sub-task", async () => {
    await t.sendText(me, "write the quarterly report");
    const [parent] = await itemsOf(me);
    await t.press(me, nowCb.tooBig(parent!.id));
    expect(lastText()).toContain("What's the tiniest first step?");

    await t.sendText(me, "- open last quarter's doc\n- copy the outline\n2) list three wins");
    const all = await itemsOf(me);
    const steps = all.filter((i) => i.parentId === parent!.id);
    expect(steps.map((s) => s.title)).toEqual([
      "open last quarter's doc",
      "copy the outline",
      "list three wins",
    ]);
    expect(lastText()).toContain("Split into 3 steps");
    expect(lastText()).toContain("↳ part of write the quarterly report");
    // The answer was not captured as a new item.
    expect(all).toHaveLength(4);
  });

  it("a pending question expires and the message is captured instead", async () => {
    await t.sendText(me, "big thing");
    const [parent] = await itemsOf(me);
    await t.press(me, nowCb.tooBig(parent!.id));
    clock = new Date("2026-12-04T10:30:00Z");
    await t.sendText(me, "unrelated thought");
    expect((await itemsOf(me)).map((i) => i.title)).toContain("unrelated thought");
  });

  it("First step is asked once and shown on the card", async () => {
    await t.sendText(me, "tax return");
    const [item] = await itemsOf(me);
    await t.press(me, nowCb.firstStep(item!.id));
    await t.sendText(me, "find last year's PDF");
    expect(lastText()).toContain("👣 find last year's PDF");
  });

  it("Let it go drops the task without guilt", async () => {
    await t.sendText(me, "learn latin");
    const [item] = await itemsOf(me);
    await t.press(me, nowCb.letGo(item!.id));
    expect((await getItem(t.db, item!.userId, item!.id))!.status).toBe("dropped");
    expect(lastText()).toContain("One less thing to hold");
  });
});

describe("snoozeUntil", () => {
  const user = { timezone: "Europe/Berlin", morningAt: "09:00:00" };
  const at = new Date("2026-12-04T09:00:00Z"); // 10:00 in Berlin

  it.each([
    ["1h", "2026-12-04T10:00:00.000Z"],
    ["tonight", "2026-12-04T18:00:00.000Z"],
    ["tomorrow", "2026-12-05T08:00:00.000Z"],
    ["week", "2026-12-11T08:00:00.000Z"],
  ] as const)("%s", (option, expected) => {
    expect(snoozeUntil(option, user, at).toISOString()).toBe(expected);
  });

  it("tonight after 18:30 means tomorrow evening", () => {
    const late = new Date("2026-12-04T18:00:00Z"); // 19:00 Berlin
    expect(snoozeUntil("tonight", user, late).toISOString()).toBe("2026-12-05T18:00:00.000Z");
  });
});
