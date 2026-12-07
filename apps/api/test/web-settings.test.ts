import { afterAll, describe, expect, it } from "vitest";
import { createTestApi } from "./api-harness.js";

const ALLOWED = [8_300_001, 8_300_002];
const t = createTestApi(ALLOWED);
afterAll(() => t.close());

describe("settings", () => {
  it("updates the schedule, timezone and AI choice", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    const res = await t.call(cookie, "PATCH", "/me", {
      timezone: "Asia/Tehran",
      morningAt: "08:30",
      dailyPicks: 2,
      aiEnabled: false,
    });
    expect(res.body).toMatchObject({
      timezone: "Asia/Tehran",
      timezoneConfirmed: true,
      morningAt: "08:30",
      dailyPicks: 2,
      aiEnabled: false,
    });
  });

  it("rejects bad values with a helpful message", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    expect((await t.call(cookie, "PATCH", "/me", { morningAt: "25:00" })).body.error).toBe(
      "Use HH:MM",
    );
    expect((await t.call(cookie, "PATCH", "/me", { timezone: "Mars/Base" })).status).toBe(400);
    expect((await t.call(cookie, "PATCH", "/me", { timezone: "UTC" })).status).toBe(200);
    expect((await t.call(cookie, "PATCH", "/me", { dailyPicks: 50 })).status).toBe(200);
    expect((await t.call(cookie, "PATCH", "/me", { dailyPicks: 51 })).status).toBe(400);
    expect((await t.call(cookie, "PATCH", "/me", { dailyPicks: 0 })).status).toBe(400);
  });

  it("exports everything the user owns, and nothing else", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    const res = await t.call(cookie, "GET", "/export");
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="wisp-export-/);
    expect(res.body).toMatchObject({
      format: "wisp-export",
      version: 1,
      profile: { telegramId: ALLOWED[0] },
    });
    expect(
      res.body.projects.every((p: { userId: number }) => p.userId === res.body.profile.id),
    ).toBe(true);
    expect(res.body.profile.pendingAction).toBeUndefined();
  });
});
