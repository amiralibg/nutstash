import { afterAll, describe, expect, inject, it } from "vitest";
import { createDb } from "../src/client.js";
import {
  captureItem,
  deleteItem,
  findArea,
  getItem,
  listAreas,
  titleFrom,
  updateItem,
} from "../src/items.js";
import { ensureUser } from "../src/users.js";

const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

let nextTelegramId = 50_000;
const newUser = async () =>
  (await ensureUser(db, { telegramId: nextTelegramId++, firstName: "Sam" }, "UTC")).user;

describe("titleFrom", () => {
  it("uses the first non-empty line", () => {
    expect(titleFrom("\n  buy milk  \nand eggs")).toBe("buy milk");
  });
  it("shortens very long lines", () => {
    const title = titleFrom("x".repeat(500));
    expect(title).toHaveLength(200);
    expect(title.endsWith("…")).toBe(true);
  });
});

describe("captureItem", () => {
  it("saves the raw text into the Inbox area, unconfirmed", async () => {
    const user = await newUser();
    const item = await captureItem(db, user.id, {
      rawText: "call the dentist",
      source: "telegram",
    });
    const inbox = await findArea(db, user.id, "Inbox");

    expect(item).toMatchObject({
      title: "call the dentist",
      status: "inbox",
      areaId: inbox?.id,
      confirmed: false,
      source: "telegram",
    });
  });
});

describe("user scoping", () => {
  it("never reads, updates or deletes another user's item", async () => {
    const owner = await newUser();
    const stranger = await newUser();
    const item = await captureItem(db, owner.id, { rawText: "secret", source: "telegram" });

    expect(await getItem(db, stranger.id, item.id)).toBeUndefined();
    expect(await updateItem(db, stranger.id, item.id, { confirmed: true })).toBeUndefined();
    expect(await deleteItem(db, stranger.id, item.id)).toBe(false);
    expect(await getItem(db, owner.id, item.id)).toMatchObject({ confirmed: false });
  });
});

describe("listAreas", () => {
  it("returns the default areas in order", async () => {
    const user = await newUser();
    expect((await listAreas(db, user.id)).map((a) => a.name)).toEqual([
      "Inbox",
      "Work",
      "Life",
      "Health",
      "Admin",
    ]);
  });
});
