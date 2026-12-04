import { items, users } from "@nutstash/db";
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { originUrl } from "../src/bot/forward.js";
import { createTestBot } from "./harness.js";

const BASE = 7_100_000;
const t = createTestBot({ allowed: Array.from({ length: 20 }, (_, i) => BASE + i) });
afterAll(() => t.close());

let me = BASE;
beforeEach(() => {
  me++;
  t.clear();
});

async function lastItem(tgId: number) {
  const [user] = await t.db.select().from(users).where(eq(users.telegramId, tgId));
  const [item] = await t.db
    .select()
    .from(items)
    .where(eq(items.userId, user!.id))
    .orderBy(desc(items.id))
    .limit(1);
  return item;
}

const channel = (username?: string) => ({
  type: "channel",
  date: 0,
  message_id: 77,
  chat: { id: -1001234567890, type: "channel", title: "Dev News", ...(username && { username }) },
});

describe("originUrl", () => {
  it("links public channels by username", () => {
    expect(originUrl(channel("devnews") as never)).toBe("https://t.me/devnews/77");
  });
  it("links private channels with the t.me/c form", () => {
    expect(originUrl(channel() as never)).toBe("https://t.me/c/1234567890/77");
  });
  it("has no link for forwards from people", () => {
    expect(
      originUrl({ type: "user", date: 0, sender_user: { id: 1, is_bot: false, first_name: "A" } }),
    ).toBeUndefined();
  });
});

describe("forwarded messages", () => {
  it("captures a forwarded channel post with a link back", async () => {
    await t.sendMessage(me, { text: "Postgres 19 is out", forward_origin: channel("devnews") });

    expect(await lastItem(me)).toMatchObject({
      source: "forward",
      title: "Postgres 19 is out",
      sourceRef: { fromName: "Dev News", url: "https://t.me/devnews/77" },
    });
    expect(t.lastCall("sendMessage")!.payload.text).toContain(
      '↪️ From <a href="https://t.me/devnews/77">Dev News</a>',
    );
  });

  it("captures a forward from a person, without a link", async () => {
    await t.sendMessage(me, {
      text: "can you review my PR?",
      forward_origin: {
        type: "user",
        date: 0,
        sender_user: { id: 5, is_bot: false, first_name: "Ana", last_name: "Lee" },
      },
    });
    expect((await lastItem(me))!.sourceRef).toMatchObject({ fromName: "Ana Lee" });
    expect(t.lastCall("sendMessage")!.payload.text).toContain("↪️ From Ana Lee");
  });

  it("captures a forwarded message that starts with a slash", async () => {
    await t.sendMessage(me, {
      text: "/deploy failed again",
      forward_origin: { type: "hidden_user", date: 0, sender_user_name: "Someone" },
    });
    expect((await lastItem(me))!.title).toBe("/deploy failed again");
  });

  it("uses the caption of a forwarded photo", async () => {
    await t.sendMessage(me, {
      photo: [{ file_id: "x", file_unique_id: "y", width: 1, height: 1 }],
      caption: "whiteboard from standup",
      forward_origin: channel("devnews"),
    });
    expect((await lastItem(me))!.title).toBe("whiteboard from standup");
  });

  it("describes a forwarded photo without a caption", async () => {
    await t.sendMessage(me, {
      photo: [{ file_id: "x", file_unique_id: "y", width: 1, height: 1 }],
      forward_origin: { type: "hidden_user", date: 0, sender_user_name: "R&D <team>" },
    });
    const item = (await lastItem(me))!;
    expect(item.title).toBe("Photo from R&D <team>");
    expect(t.lastCall("sendMessage")!.payload.text).toContain("Photo from R&amp;D &lt;team&gt;");
  });
});
