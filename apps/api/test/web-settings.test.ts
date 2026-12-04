import { afterAll, describe, expect, it } from "vitest";
import { createTestApi } from "./api-harness.js";

const ALLOWED = [8_300_001, 8_300_002];
const t = createTestApi(ALLOWED);
afterAll(() => t.close());

describe("projects", () => {
  it("creates projects, keeps 'where I left off' notes, and edits them", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    const initial = await t.call(cookie, "GET", "/projects");
    const work = initial.body.areas.find((a: { name: string }) => a.name === "Work");

    const created = await t.call(cookie, "POST", "/projects", { name: "Billing", areaId: work.id });
    const billing = created.body.projects.find((p: { name: string }) => p.name === "Billing");
    expect(billing).toMatchObject({ status: "active", openCount: 0, lastNote: null });
    expect(
      (await t.call(cookie, "POST", "/projects", { name: "Billing", areaId: work.id })).status,
    ).toBe(409);

    await t.call(cookie, "POST", `/projects/${billing.id}/notes`, { body: "first note" });
    const noted = await t.call(cookie, "POST", `/projects/${billing.id}/notes`, {
      body: "Left off in retry.ts, next: add jitter",
    });
    expect(noted.body.projects[0].lastNote.body).toBe("Left off in retry.ts, next: add jitter");

    const paused = await t.call(cookie, "PATCH", `/projects/${billing.id}`, {
      status: "paused",
      keywords: ["invoice"],
    });
    expect(paused.body.projects[0]).toMatchObject({ status: "paused", keywords: ["invoice"] });
  });

  it("edits area keywords but protects the Inbox name", async () => {
    const cookie = await t.login(ALLOWED[1]!);
    const { body } = await t.call(cookie, "GET", "/projects");
    const inbox = body.areas.find((a: { name: string }) => a.name === "Inbox");
    const health = body.areas.find((a: { name: string }) => a.name === "Health");
    const updated = await t.call(cookie, "PATCH", `/areas/${health.id}`, {
      keywords: ["Gym", "doctor"],
    });
    expect(updated.body.areas.find((a: { id: number }) => a.id === health.id).keywords).toEqual([
      "gym",
      "doctor",
    ]);
    expect((await t.call(cookie, "PATCH", `/areas/${inbox.id}`, { name: "Stuff" })).status).toBe(
      400,
    );
  });

  it("cannot touch another user's project", async () => {
    const a = await t.login(ALLOWED[0]!);
    const b = await t.login(ALLOWED[1]!);
    const theirs = (await t.call(a, "GET", "/projects")).body.projects[0];
    expect((await t.call(b, "PATCH", `/projects/${theirs.id}`, { name: "mine now" })).status).toBe(
      404,
    );
    expect((await t.call(b, "POST", `/projects/${theirs.id}/notes`, { body: "x" })).status).toBe(
      404,
    );
  });
});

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
    expect((await t.call(cookie, "PATCH", "/me", { dailyPicks: 10 })).status).toBe(200);
    expect((await t.call(cookie, "PATCH", "/me", { dailyPicks: 11 })).status).toBe(400);
    expect((await t.call(cookie, "PATCH", "/me", { dailyPicks: 0 })).status).toBe(400);
  });

  it("exports everything the user owns, and nothing else", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    const res = await t.call(cookie, "GET", "/export");
    expect(res.headers.get("content-disposition")).toMatch(
      /attachment; filename="nutstash-export-/,
    );
    expect(res.body).toMatchObject({
      format: "nutstash-export",
      version: 1,
      profile: { telegramId: ALLOWED[0] },
    });
    expect(
      res.body.projects.every((p: { userId: number }) => p.userId === res.body.profile.id),
    ).toBe(true);
    expect(res.body.profile.pendingAction).toBeUndefined();
  });
});
