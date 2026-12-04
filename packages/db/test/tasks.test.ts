import { afterAll, describe, expect, inject, it } from "vitest";
import { createDb } from "../src/client.js";
import { captureItem, getItem } from "../src/items.js";
import {
  completeItem,
  getDayPlan,
  listCandidates,
  setDayEnergy,
  setDayPicks,
  snoozeItem,
  splitItem,
} from "../src/tasks.js";
import { ensureUser } from "../src/users.js";

const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

let nextTelegramId = 70_000;
const newUser = async () =>
  (await ensureUser(db, { telegramId: nextTelegramId++, firstName: "Sam" }, "UTC")).user;
const capture = (userId: number, rawText: string) =>
  captureItem(db, userId, { rawText, source: "telegram" });
const now = new Date("2026-12-04T10:00:00Z");

describe("listCandidates", () => {
  it("leaves out snoozed items until they wake up", async () => {
    const user = await newUser();
    const item = await capture(user.id, "later");
    await snoozeItem(db, user.id, item.id, new Date("2026-12-04T12:00:00Z"));

    expect(await listCandidates(db, user.id, now)).toEqual([]);
    const later = await listCandidates(db, user.id, new Date("2026-12-04T12:00:01Z"));
    expect(later.map((i) => i.id)).toEqual([item.id]);
  });

  it("offers sub-tasks instead of their parent", async () => {
    const user = await newUser();
    const parent = await capture(user.id, "write the report");
    const steps = await splitItem(db, user.id, parent.id, ["outline", "draft intro"]);

    const ids = (await listCandidates(db, user.id, now)).map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(steps.map((s) => s.id)));
    expect(ids).not.toContain(parent.id);
    expect(steps[0]).toMatchObject({ status: "next", parentId: parent.id, confirmed: true });
  });
});

describe("completeItem", () => {
  it("finishes the parent with its last sub-task", async () => {
    const user = await newUser();
    const parent = await capture(user.id, "move flat");
    const [a, b] = await splitItem(db, user.id, parent.id, ["book van", "pack books"]);

    expect((await completeItem(db, user.id, a!.id, now)).parent).toBeUndefined();
    const { parent: finished } = await completeItem(db, user.id, b!.id, now);
    expect(finished).toMatchObject({ id: parent.id, status: "done" });
  });

  it("is idempotent", async () => {
    const user = await newUser();
    const item = await capture(user.id, "x");
    await completeItem(db, user.id, item.id, now);
    expect((await completeItem(db, user.id, item.id, now)).item).toBeUndefined();
    expect((await getItem(db, user.id, item.id))!.status).toBe("done");
  });
});

describe("day plans", () => {
  it("stores energy and ordered picks for a date", async () => {
    const user = await newUser();
    const [a, b] = [await capture(user.id, "a"), await capture(user.id, "b")];
    await setDayEnergy(db, user.id, "2026-12-04", "low");
    await setDayPicks(db, user.id, "2026-12-04", [b.id, a.id]);
    await setDayPicks(db, user.id, "2026-12-04", [b.id, a.id]);

    expect(await getDayPlan(db, user.id, "2026-12-04")).toMatchObject({
      energy: "low",
      itemIds: [b.id, a.id],
    });
    expect(await getDayPlan(db, user.id, "2026-12-05")).toBeUndefined();
  });
});
