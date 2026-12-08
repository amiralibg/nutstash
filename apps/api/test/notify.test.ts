import {
  notificationPrefs,
  notificationsSent,
  pushSubscriptions,
  reminders,
  users,
} from "@wisp/db";
import { eq } from "drizzle-orm";
import type { InlineKeyboard } from "grammy";
import pino from "pino";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Notifier } from "../src/notify/notifier.js";
import type { PushSender, PushTarget, TelegramSender } from "../src/notify/senders.js";
import { createTestApi } from "./api-harness.js";

const ALLOWED = [8_900_001, 8_900_002, 8_900_003, 8_900_004];
let now = new Date("2026-12-07T12:00:00Z");
const t = createTestApi(ALLOWED, now, { canvas: true });
afterAll(() => t.close());

class FakePush implements PushSender {
  sent: { endpoint: string; payload: string }[] = [];
  gone = new Set<string>();
  async send(target: PushTarget, payload: string) {
    if (this.gone.has(target.endpoint)) return "gone" as const;
    this.sent.push({ endpoint: target.endpoint, payload });
    return "ok" as const;
  }
}
class FakeTelegram implements TelegramSender {
  sent: { chatId: number; html: string; keyboard: InlineKeyboard }[] = [];
  fail = false;
  async send(chatId: number, html: string, keyboard: InlineKeyboard) {
    if (this.fail) throw new Error("telegram down");
    this.sent.push({ chatId, html, keyboard });
  }
}

const push = new FakePush();
const telegram = new FakeTelegram();
const notifier = new Notifier({
  db: t.db,
  logger: pino({ level: "silent" }),
  push,
  telegram,
  publicUrl: "https://wisp.example.com",
  now: () => now,
});

beforeEach(() => {
  push.sent = [];
  telegram.sent = [];
  telegram.fail = false;
  now = new Date("2026-12-07T12:00:00Z");
});

async function setup(tg: number, prefs: { push?: boolean; telegram?: boolean }) {
  await t.login(tg);
  const [u] = await t.db.select().from(users).where(eq(users.telegramId, tg));
  await t.db
    .update(users)
    .set({ timezone: "UTC", quietStart: "23:00", quietEnd: "08:00" })
    .where(eq(users.id, u!.id));
  await t.db.insert(notificationPrefs).values({
    userId: u!.id,
    push: prefs.push ?? false,
    telegram: prefs.telegram ?? false,
    since: new Date("2026-12-07T00:00:00Z"),
  });
  return u!.id;
}

const due = (
  userId: number,
  lineId: string,
  at: string,
  extra: Partial<typeof reminders.$inferInsert> = {},
) =>
  t.db.insert(reminders).values({
    userId,
    itemId: `item-${lineId}`,
    lineId,
    dueAt: new Date(at),
    label: `do ${lineId}`,
    isTask: true,
    ...extra,
  });

describe("Notifier", () => {
  it("sends a due reminder once per channel, with Done and +1h on Telegram", async () => {
    const id = await setup(ALLOWED[0]!, { push: true, telegram: true });
    await t.db
      .insert(pushSubscriptions)
      .values({ userId: id, endpoint: "https://push.example/a", p256dh: "p", auth: "a" });
    await due(id, "rent", "2026-12-07T11:59:00Z");
    await due(id, "later", "2026-12-07T15:00:00Z"); // not yet due

    expect(await notifier.tick()).toBe(2);
    expect(JSON.parse(push.sent[0]!.payload)).toMatchObject({
      title: "Due now",
      body: "do rent",
      url: "/?item=item-rent",
    });
    expect(telegram.sent[0]!.chatId).toBe(ALLOWED[0]);
    expect(telegram.sent[0]!.html).toBe("⏰ <b>do rent</b>");
    const buttons = telegram.sent[0]!.keyboard.inline_keyboard.flat();
    expect(buttons.map((b) => ("callback_data" in b ? b.callback_data : b.text))).toEqual([
      expect.stringMatching(/^wrd:\d+$/),
      expect.stringMatching(/^wrs:\d+$/),
      "Open the canvas",
    ]);

    // Next minute: nothing new.
    now = new Date("2026-12-07T12:01:00Z");
    expect(await notifier.tick()).toBe(0);
  });

  it("holds reminders through quiet hours, skips old ones and ones from before turning on", async () => {
    const id = await setup(ALLOWED[1]!, { telegram: true });
    await due(id, "night", "2026-12-07T23:30:00Z");
    await due(id, "ancient", "2026-12-06T20:00:00Z"); // before `since`
    now = new Date("2026-12-07T23:45:00Z");
    expect(await notifier.tick()).toBe(0);
    now = new Date("2026-12-08T08:01:00Z");
    expect(await notifier.tick()).toBe(1);
    expect(telegram.sent.map((m) => m.html)).toEqual(["⏰ <b>do night</b>"]);
  });

  it("retries next time when a send fails, and drops push endpoints that are gone", async () => {
    const id = await setup(ALLOWED[2]!, { push: true, telegram: true });
    await t.db
      .insert(pushSubscriptions)
      .values({ userId: id, endpoint: "https://push.example/gone", p256dh: "p", auth: "a" });
    push.gone.add("https://push.example/gone");
    await due(id, "x", "2026-12-07T11:00:00Z", {
      kind: "timer",
      isTask: false,
      label: "Focus block",
    });
    telegram.fail = true;
    expect(await notifier.tick()).toBe(0);
    expect(
      await t.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, id)),
    ).toHaveLength(0);
    telegram.fail = false;
    expect(await notifier.tick()).toBe(1);
    expect(telegram.sent[0]!.html).toBe("⏱ Time's up: <b>Focus block</b>");
    // Timers get no Done / +1h.
    expect(telegram.sent[0]!.keyboard.inline_keyboard.flat()).toHaveLength(1);
    const rows = await t.db
      .select()
      .from(notificationsSent)
      .where(eq(notificationsSent.userId, id));
    expect(rows.map((r) => r.channel)).toEqual(["telegram"]);
  });
});

describe("notification settings", () => {
  it("shows what's available, and turning a channel on starts it fresh", async () => {
    const cookie = await t.login(ALLOWED[3]!);
    const s = await t.call(cookie, "GET", "/notifications");
    expect(s.body).toEqual({
      push: { available: false, enabled: false, vapidKey: null },
      telegram: { available: true, enabled: false },
    });
    const on = await t.call(cookie, "PATCH", "/notifications", { telegram: true });
    expect(on.body.telegram.enabled).toBe(true);
    const [u] = await t.db.select().from(users).where(eq(users.telegramId, ALLOWED[3]!));
    const [p] = await t.db
      .select()
      .from(notificationPrefs)
      .where(eq(notificationPrefs.userId, u!.id));
    expect(p!.since.getTime()).toBe(now.getTime());
    expect(
      (
        await t.call(cookie, "POST", "/push/subscriptions", {
          endpoint: "https://push.example/z",
          keys: { p256dh: "p", auth: "a" },
        })
      ).status,
    ).toBe(200);
    expect((await t.call(cookie, "POST", "/push/subscriptions", { endpoint: "nope" })).status).toBe(
      400,
    );
  });
});
