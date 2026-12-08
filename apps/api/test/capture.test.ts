import { findArea, getItem, items, projects, users } from "@nutstash/db";
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { cb } from "../src/bot/callbacks.js";
import { createTestBot } from "./harness.js";

let telegramId = 7_000_000;
let clock = new Date("2026-12-05T10:00:00Z");
const ALLOWED = Array.from({ length: 50 }, (_, i) => 7_000_000 + i);
const t = createTestBot({ allowed: ALLOWED, now: () => clock });
afterAll(() => t.close());

let me: number;
beforeEach(() => {
  me = telegramId++;
  clock = new Date();
  t.clear();
});

async function userId(tgId: number) {
  const [user] = await t.db.select().from(users).where(eq(users.telegramId, tgId));
  return user!.id;
}

async function lastItem(tgId: number) {
  const [item] = await t.db
    .select()
    .from(items)
    .where(eq(items.userId, await userId(tgId)))
    .orderBy(desc(items.id))
    .limit(1);
  return item;
}

describe("text capture", () => {
  it("saves any message as an item and replies with area/project buttons", async () => {
    await t.sendText(me, "fix flaky test in billing");

    const item = await lastItem(me);
    expect(item).toMatchObject({ title: "fix flaky test in billing", source: "telegram" });

    const reply = t.lastCall("sendMessage")!;
    expect(reply.payload.text).toContain("<b>fix flaky test in billing</b>");
    const buttons = JSON.stringify(reply.payload.reply_markup);
    expect(buttons).toContain(cb.areaMenu(item!.id));
    expect(buttons).toContain(cb.projectMenu(item!.id));
    expect(buttons).toContain(cb.undo(item!.id));
    expect(item!.botMessageId).toBeTypeOf("number");
  });

  it("escapes HTML in the confirmation", async () => {
    await t.sendText(me, "<script>alert(1)</script>");
    expect(t.lastCall("sendMessage")!.payload.text).toContain("&lt;script&gt;");
  });

  it("does not capture commands", async () => {
    await t.sendText(me, "/help");
    expect(await lastItem(me)).toBeUndefined();
  });

  it("ignores people who are not allowed, without storing anything", async () => {
    await t.sendText(999, "hello");
    expect(t.lastCall("sendMessage")!.payload.text).toContain("belongs to someone else");
    const rows = await t.db.select().from(users).where(eq(users.telegramId, 999));
    expect(rows).toHaveLength(0);
  });
});

describe("fixing area and project", () => {
  it("sets the area from the menu and marks the item confirmed", async () => {
    await t.sendText(me, "renew passport");
    const item = (await lastItem(me))!;
    const admin = (await findArea(t.db, await userId(me), "Admin"))!;

    await t.press(me, cb.areaMenu(item.id));
    expect(JSON.stringify(t.lastCall("editMessageReplyMarkup")!.payload)).toContain(
      cb.setArea(item.id, admin.id),
    );

    await t.press(me, cb.setArea(item.id, admin.id));
    expect(await getItem(t.db, await userId(me), item.id)).toMatchObject({
      areaId: admin.id,
      confirmed: true,
    });
    expect(t.lastCall("editMessageText")!.payload.text).toContain("🗂 Admin");
  });

  it("picking a project moves the item to the project's area", async () => {
    const uid = (await t.sendText(me, "first"), await userId(me));
    const work = (await findArea(t.db, uid, "Work"))!;
    const [billing] = await t.db
      .insert(projects)
      .values({ userId: uid, areaId: work.id, name: "Billing" })
      .returning();
    await t.sendText(me, "fix flaky test");
    const item = (await lastItem(me))!;

    await t.press(me, cb.setProject(item.id, billing!.id));

    expect(await getItem(t.db, uid, item.id)).toMatchObject({
      projectId: billing!.id,
      areaId: work.id,
      confirmed: true,
    });
  });

  it("refuses to touch another user's item", async () => {
    await t.sendText(me, "mine");
    const item = (await lastItem(me))!;
    const other = telegramId++;
    await t.sendText(other, "hello");
    const otherAdmin = (await findArea(t.db, await userId(other), "Admin"))!;

    await t.press(other, cb.setArea(item.id, otherAdmin.id));

    expect(t.lastCall("answerCallbackQuery")!.payload.text).toBe("That item isn't there anymore.");
    expect((await getItem(t.db, await userId(me), item.id))!.areaId).not.toBe(otherAdmin.id);
  });
});

describe("task or note", () => {
  it("saves captures as tasks, and one tap makes it a note and back", async () => {
    await t.sendText(me, "the name of that cafe in Lisbon");
    const item = (await lastItem(me))!;
    expect(item.kind).toBe("task");
    expect(t.lastCall("sendMessage")!.payload.text).toContain("Task saved");
    expect(JSON.stringify(t.lastCall("sendMessage")!.payload.reply_markup)).toContain(
      cb.kind(item.id),
    );

    await t.press(me, cb.kind(item.id));
    expect((await lastItem(me))!.kind).toBe("note");
    expect(t.lastCall("editMessageText")!.payload.text).toContain("Note saved");

    await t.press(me, cb.kind(item.id));
    expect((await lastItem(me))!.kind).toBe("task");
  });
});

describe("undo", () => {
  it("deletes the item within 60 seconds", async () => {
    await t.sendText(me, "oops");
    const item = (await lastItem(me))!;
    clock = new Date(item.createdAt.getTime() + 30_000);

    await t.press(me, cb.undo(item.id));

    expect(await lastItem(me)).toBeUndefined();
    expect(t.lastCall("editMessageText")!.payload.text).toBe("↩️ Removed.");
  });

  it("keeps the item after 60 seconds and removes the stale button", async () => {
    await t.sendText(me, "keep me");
    const item = (await lastItem(me))!;
    clock = new Date(item.createdAt.getTime() + 61_000);

    await t.press(me, cb.undo(item.id));

    expect(await lastItem(me)).toBeDefined();
    expect(JSON.stringify(t.lastCall("editMessageText")!.payload)).not.toContain(cb.undo(item.id));
  });
});
