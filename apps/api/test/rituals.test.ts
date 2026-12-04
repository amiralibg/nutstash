import { completeItem, getDayPlan, items, users } from "@nutstash/db";
import { asc, eq } from "drizzle-orm";
import pino from "pino";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eveningCb, tzCb } from "../src/bot/callbacks.js";
import { findZones, suggestZones } from "../src/bot/handlers/timezone.js";
import { dueRitual, isQuiet, runRitualsTick } from "../src/services/rituals.js";
import { createTestBot } from "./harness.js";

const BASE = 7_700_000;
let clock = new Date("2026-12-04T09:01:00Z"); // test users are in UTC
const t = createTestBot({
  allowed: Array.from({ length: 30 }, (_, i) => BASE + i),
  now: () => clock,
});
afterAll(() => t.close());

const sendMessage = vi.fn(async () => ({}));
let myUserId = 0;
const deps = () => ({
  db: t.db,
  logger: pino({ level: "silent" }),
  telegram: { sendMessage } as never,
  now: () => clock,
  onlyUserIds: [myUserId],
});

let me = BASE;
beforeEach(async () => {
  me++;
  t.clear();
  sendMessage.mockClear();
  clock = new Date("2026-12-04T09:01:00Z");
});

const user = async () => (await t.db.select().from(users).where(eq(users.telegramId, me)))[0]!;
const sentTo = (tgId: number) =>
  sendMessage.mock.calls
    .filter((c) => (c as unknown[])[0] === tgId)
    .map((c) => (c as unknown[])[1] as string);
const setSchedule = (fields: Partial<typeof users.$inferInsert>) =>
  t.db.update(users).set(fields).where(eq(users.telegramId, me));

describe("schedule rules", () => {
  const base = { quietStart: "23:00:00", quietEnd: "08:00:00" };
  it("quiet hours wrap midnight", () => {
    expect(isQuiet(base, 23 * 60 + 30)).toBe(true);
    expect(isQuiet(base, 7 * 60)).toBe(true);
    expect(isQuiet(base, 8 * 60)).toBe(false);
  });

  it("finds the due ritual in the user's timezone", () => {
    const u = {
      ...base,
      timezone: "Asia/Tehran",
      morningAt: "09:00:00",
      eveningAt: "21:30:00",
    } as never;
    expect(dueRitual(u, new Date("2026-12-04T05:31:00Z"))).toBe("morning"); // 09:01 Tehran
    expect(dueRitual(u, new Date("2026-12-04T18:00:00Z"))).toBe("evening"); // 21:30 Tehran
    expect(dueRitual(u, new Date("2026-12-04T10:00:00Z"))).toBeUndefined(); // 13:30
  });
});

describe("morning brief", () => {
  it("goes out once, and its picks are today's plan even if ignored", async () => {
    await t.sendText(me, "a");
    await t.sendText(me, "b");
    await setSchedule({ morningAt: "09:00", eveningAt: "21:30" });

    myUserId = (await user()).id;
    await runRitualsTick(deps());
    clock = new Date("2026-12-04T09:02:00Z");
    myUserId = (await user()).id;
    await runRitualsTick(deps());

    const sent = sentTo(me);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("☀️ Good morning, Sam. Here are your 2 things");
    expect((await getDayPlan(t.db, (await user()).id, "2026-12-04"))!.itemIds).toHaveLength(2);
  });

  it("stays quiet when there is nothing to plan", async () => {
    await t.sendText(me, "/help");
    await setSchedule({ morningAt: "09:00" });
    myUserId = (await user()).id;
    await runRitualsTick(deps());
    expect(sentTo(me)).toEqual([]);
  });

  it("is not sent late in the afternoon after downtime", async () => {
    await t.sendText(me, "a");
    await setSchedule({ morningAt: "09:00" });
    clock = new Date("2026-12-04T14:00:00Z");
    myUserId = (await user()).id;
    await runRitualsTick(deps());
    expect(sentTo(me)).toEqual([]);
  });

  it("respects quiet hours", async () => {
    await t.sendText(me, "a");
    await setSchedule({ morningAt: "07:00", quietEnd: "08:00" });
    clock = new Date("2026-12-04T07:05:00Z");
    myUserId = (await user()).id;
    await runRitualsTick(deps());
    expect(sentTo(me)).toEqual([]);
  });
});

describe("evening shutdown", () => {
  it("celebrates today's wins, then tags what you send next", async () => {
    await t.sendText(me, "ship release");
    const [item] = await t.db
      .select()
      .from(items)
      .where(eq(items.userId, (await user()).id));
    await completeItem(t.db, item!.userId, item!.id, new Date("2026-12-04T15:00:00Z"));
    await setSchedule({ eveningAt: "21:30" });
    clock = new Date("2026-12-04T21:31:00Z");

    myUserId = (await user()).id;
    await runRitualsTick(deps());
    const [text] = sentTo(me);
    expect(text).toContain("Today you finished");
    expect(text).toContain("<s>ship release</s>");
    expect(text).toContain("Nothing is late");

    await t.sendText(me, "call mum");
    const rows = await t.db
      .select()
      .from(items)
      .where(eq(items.userId, item!.userId))
      .orderBy(asc(items.id));
    expect(rows.at(-1)).toMatchObject({ title: "call mum", tags: ["evening"] });
  });

  it("leaves out the wins section on a day without any, silently", async () => {
    await t.sendText(me, "/shutdown");
    const text = t.lastCall("sendMessage")!.payload.text as string;
    expect(text).not.toContain("Today you finished");
    expect(text).toContain("What's still in your head?");
  });

  it("Done for today closes the capture window", async () => {
    await t.sendText(me, "/shutdown");
    await t.press(me, eveningCb.close());
    expect((await user()).pendingAction).toBeNull();
    expect(t.lastCall("sendMessage")!.payload.text).toContain("See you tomorrow");
  });
});

describe("timezone onboarding", () => {
  it("asks on /start and saves the choice", async () => {
    await t.sendText(me, "/start");
    expect(JSON.stringify(t.lastCall("sendMessage")!.payload.reply_markup)).toContain("tz:");
    await t.press(me, tzCb.set("Asia/Tehran"));
    expect(await user()).toMatchObject({ timezone: "Asia/Tehran", timezoneConfirmed: true });
  });

  it("finds a typed city", async () => {
    await t.sendText(me, "/start");
    await t.press(me, tzCb.other());
    await t.sendText(me, "new york");
    expect(JSON.stringify(t.lastCall("sendMessage")!.payload.reply_markup)).toContain(
      "tz:America/New_York",
    );
  });

  it("suggests zones from the language", () => {
    expect(suggestZones("UTC", "fa")[0]).toBe("Asia/Tehran");
    expect(findZones("Tehran")).toEqual(["Asia/Tehran"]);
    expect(findZones("europe/paris")).toEqual(["Europe/Paris"]);
  });
});
