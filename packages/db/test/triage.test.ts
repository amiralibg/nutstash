import { afterAll, describe, expect, inject, it } from "vitest";
import { createDb } from "../src/client.js";
import { findArea } from "../src/items.js";
import { findOrCreateProject, learnedWords, recordCorrection } from "../src/triage.js";
import { ensureUser } from "../src/users.js";

const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

let nextTelegramId = 60_000;
const newUser = async () =>
  (await ensureUser(db, { telegramId: nextTelegramId++, firstName: "Sam" }, "UTC")).user;

describe("recordCorrection", () => {
  it("counts words per destination, including no project", async () => {
    const user = await newUser();
    const life = (await findArea(db, user.id, "Life"))!;
    await recordCorrection(db, user.id, ["milk", "eggs"], life.id, null);
    await recordCorrection(db, user.id, ["milk"], life.id, null);

    const rows = await learnedWords(db, user.id, ["milk", "eggs", "bread"]);
    expect(rows).toEqual(
      expect.arrayContaining([
        { word: "milk", areaId: life.id, projectId: null, count: 2 },
        { word: "eggs", areaId: life.id, projectId: null, count: 1 },
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it("keeps each user's words separate", async () => {
    const a = await newUser();
    const b = await newUser();
    await recordCorrection(db, a.id, ["secret"], (await findArea(db, a.id, "Work"))!.id, null);
    expect(await learnedWords(db, b.id, ["secret"])).toEqual([]);
  });
});

describe("findOrCreateProject", () => {
  it("creates once and then reuses", async () => {
    const user = await newUser();
    const work = (await findArea(db, user.id, "Work"))!;
    const first = await findOrCreateProject(db, user.id, "billing", work.id);
    const second = await findOrCreateProject(db, user.id, "billing", work.id);
    expect(second.id).toBe(first.id);
  });
});
