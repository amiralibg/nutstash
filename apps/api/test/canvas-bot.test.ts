import { notificationsSent, users } from "@wisp/db";
import type { LineRecord } from "@wisp/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createTestBot } from "./harness.js";

const ALLOWED = Array.from({ length: 20 }, (_, i) => 7_700_000 + i);
let next = 0;
const t = createTestBot({ allowed: ALLOWED, canvas: true });
afterAll(() => t.close());

let me: number;
beforeEach(async () => {
  me = ALLOWED[next++]!;
  t.clear();
  // Put this user on the canvas (what the v0.2.0 migration does).
  await t.sendText(me, "/help");
  await t.db
    .update(users)
    .set({ canvasMigratedAt: new Date(), timezone: "UTC" })
    .where(eq(users.telegramId, me));
  t.clear();
});

async function doc(tg: number): Promise<Y.Doc> {
  const [u] = await t.db.select().from(users).where(eq(users.telegramId, tg));
  const id = await t.canvas!.docIdFor(u!.id);
  return t.canvas!.doc(id);
}
const textBlocks = (d: Y.Doc) =>
  [...d.getMap<Y.Map<unknown>>("items").values()]
    .filter((y) => y.get("type") === "text")
    .map((y) =>
      ((y.get("data") as Y.Map<unknown>).get("lines") as LineRecord[]).map((l) => l.text),
    );

describe("the bot on the canvas", () => {
  it("lands captures in the Inbox as tasks, with Undo and Make it a note", async () => {
    await t.sendText(me, "buy oat milk");
    const d = await doc(me);
    expect(textBlocks(d)).toEqual(expect.arrayContaining([["# Inbox"], ["[ ] buy oat milk"]]));
    const reply = t.lastCall("sendMessage")!;
    expect(reply.payload.text).toBe("☑️ Task in your Inbox.");
    const buttons = JSON.stringify(reply.payload.reply_markup);
    expect(buttons).toContain("Make it a note");
    expect(buttons).toContain("https://wisp.example.com/");

    const note = /"callback_data":"(wn:[^"]+)"/.exec(buttons)![1]!;
    await t.press(me, note);
    expect(textBlocks(await doc(me))).toEqual(expect.arrayContaining([["buy oat milk"]]));
    const edited = t.lastCall("editMessageText")!.payload;
    expect(edited.text).toBe("📝 Note in your Inbox.");
    const task = /"callback_data":"(wt:[^"]+)"/.exec(JSON.stringify(edited.reply_markup))![1]!;
    await t.press(me, task);
    expect(textBlocks(await doc(me))).toEqual(expect.arrayContaining([["[ ] buy oat milk"]]));
    expect(t.lastCall("editMessageText")!.payload.text).toBe("☑️ Task in your Inbox.");

    const undo = /"callback_data":"(wu:[^"]+)"/.exec(buttons)![1]!;
    await t.press(me, undo);
    expect(textBlocks(await doc(me)).flat()).not.toContain("[ ] buy oat milk");
  });

  it("keeps the rest of a long capture as plain lines under the task", async () => {
    await t.sendText(me, "call the plumber\nthe one from last time, number on the fridge");
    expect(textBlocks(await doc(me)).flat()).toEqual(
      expect.arrayContaining([
        "[ ] call the plumber",
        "the one from last time, number on the fridge",
      ]),
    );
  });

  it("makes @time captures tasks and keeps remember: for memory", async () => {
    await t.sendText(me, "remember: I work best before noon");
    expect(t.lastCall("sendMessage")!.payload.text).toBe("🧠 Remembered: I work best before noon");
    await t.sendText(me, "pay rent @tomorrow");
    expect(t.lastCall("sendMessage")!.payload.text).toBe("☑️ Task in your Inbox.");
    const d = await doc(me);
    expect(d.getArray("memory").length).toBe(1);
    expect(textBlocks(d).flat()).toContain("[ ] pay rent @tomorrow");
  });

  it("keeps the source link of forwards from channels", async () => {
    await t.sendMessage(me, {
      text: "Release notes are out",
      forward_origin: {
        type: "channel",
        date: 0,
        message_id: 77,
        chat: { id: -1001234, type: "channel", title: "Dev News", username: "devnews" },
      },
    });
    expect(textBlocks(await doc(me)).flat()).toContain("↪ Dev News https://t.me/devnews/77");
  });

  it("/now shows due lines with Done and +1h that work", async () => {
    const d = await doc(me);
    const [u] = await t.db.select().from(users).where(eq(users.telegramId, me));
    const docId = await t.canvas!.docIdFor(u!.id);
    await t.canvas!.change(docId, (x) => {
      const y = new Y.Map<unknown>();
      const data = new Y.Map<unknown>();
      data.set("lines", [
        {
          id: "L1",
          text: "[ ] call the bank @9am",
          created: 0,
          touched: Date.now(),
          due: Date.now() - 60_000,
        },
      ]);
      y.set("type", "text");
      y.set("x", 0);
      y.set("y", 0);
      y.set("z", "a5");
      y.set("data", data);
      y.set("meta", new Y.Map());
      x.getMap<Y.Map<unknown>>("items").set("due-block", y);
    });
    void d;
    await t.sendText(me, "/now");
    const reply = t.lastCall("sendMessage")!;
    expect(reply.payload.text).toContain("<b>Now</b>");
    expect(reply.payload.text).toContain("call the bank");
    const done = /"callback_data":"(wd:[^"]+)"/.exec(
      JSON.stringify(reply.payload.reply_markup),
    )![1]!;
    await t.press(me, done);
    expect(textBlocks(await doc(me)).flat()).toContain("[x] call the bank @9am");
  });

  it("Done and +1h on a sent reminder work, but only for its owner", async () => {
    const [u] = await t.db.select().from(users).where(eq(users.telegramId, me));
    const docId = await t.canvas!.docIdFor(u!.id);
    await t.canvas!.change(docId, (x) => {
      const y = new Y.Map<unknown>();
      const data = new Y.Map<unknown>();
      data.set("lines", [
        { id: "R1", text: "[ ] pay rent", created: 0, touched: 0, due: 1 },
        { id: "R2", text: "[ ] water plants", created: 0, touched: 0, due: 1 },
      ]);
      y.set("type", "text");
      y.set("data", data);
      y.set("meta", new Y.Map());
      x.getMap<Y.Map<unknown>>("items").set("rem-block", y);
    });
    const sent = (lineId: string, userId = u!.id) =>
      t.db
        .insert(notificationsSent)
        .values({ userId, itemId: "rem-block", lineId, dueAt: new Date(1), channel: "telegram" })
        .returning({ id: notificationsSent.id })
        .then((r) => r[0]!.id);

    await t.press(me, `wrd:${await sent("R1")}`);
    expect(textBlocks(await doc(me)).flat()).toContain("[x] pay rent");

    await t.press(me, `wrs:${await sent("R2")}`);
    const lines = (
      (await doc(me))
        .getMap<Y.Map<unknown>>("items")
        .get("rem-block")!
        .get("data") as Y.Map<unknown>
    ).get("lines") as LineRecord[];
    expect(lines[1]!.snoozeUntil).toBeGreaterThan(Date.now());

    // Someone else's reminder id: nothing happens.
    const [other] = await t.db.select().from(users).where(eq(users.telegramId, ALLOWED[0]!));
    t.clear();
    await t.press(me, `wrd:${await sent("R2", other!.id)}`);
    expect(JSON.stringify(t.lastCall("answerCallbackQuery")?.payload)).toMatch(/Too late/);
  });
});
