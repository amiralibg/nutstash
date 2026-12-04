import { eq } from "drizzle-orm";
import { afterAll, describe, expect, inject, it } from "vitest";
import { createDb } from "../src/client.js";
import { areas, users } from "../src/schema.js";
import { DEFAULT_AREAS, ensureUser } from "../src/users.js";

const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

let nextTelegramId = 1000;
const profile = () => ({ telegramId: nextTelegramId++, firstName: "Sam" });

describe("ensureUser", () => {
  it("creates a user with schedule defaults and the default areas", async () => {
    const { user, isNew } = await ensureUser(db, profile(), "Europe/Berlin");

    expect(isNew).toBe(true);
    expect(user).toMatchObject({
      timezone: "Europe/Berlin",
      timezoneConfirmed: false,
      morningAt: "09:00:00",
      eveningAt: "21:30:00",
      dailyPicks: 3,
    });
    const rows = await db.select().from(areas).where(eq(areas.userId, user.id));
    expect(rows.map((a) => a.name)).toEqual(DEFAULT_AREAS.map((a) => a.name));
  });

  it("returns the existing user on later calls without duplicating areas", async () => {
    const p = profile();
    const first = await ensureUser(db, p, "UTC");
    const second = await ensureUser(db, p, "UTC");

    expect(second).toEqual({ user: first.user, isNew: false });
    const rows = await db.select().from(areas).where(eq(areas.userId, first.user.id));
    expect(rows).toHaveLength(DEFAULT_AREAS.length);
  });

  it("is safe when the first two messages arrive at the same time", async () => {
    const p = profile();
    const results = await Promise.all([ensureUser(db, p, "UTC"), ensureUser(db, p, "UTC")]);

    expect(results.filter((r) => r.isNew)).toHaveLength(1);
    const rows = await db.select().from(users).where(eq(users.telegramId, p.telegramId));
    expect(rows).toHaveLength(1);
  });

  it("keeps each user's areas separate", async () => {
    const a = await ensureUser(db, profile(), "UTC");
    const b = await ensureUser(db, profile(), "UTC");
    const aAreas = await db.select().from(areas).where(eq(areas.userId, a.user.id));
    expect(aAreas.every((area) => area.userId === a.user.id)).toBe(true);
    expect(aAreas.map((x) => x.id)).not.toContain(
      (await db.select().from(areas).where(eq(areas.userId, b.user.id)))[0]?.id,
    );
  });
});
