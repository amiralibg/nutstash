import { AiError, AiProvider, type AiBackend, type StructuredRequest } from "@wisp/ai";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { z } from "zod";
import { createTestApi } from "./api-harness.js";

/** Answers by task name and records what was sent. */
class FakeBackend implements AiBackend {
  readonly name = "fake";
  sent: StructuredRequest<z.ZodType>[] = [];
  fail = false;
  async structured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<z.infer<S>> {
    this.sent.push(req);
    if (this.fail) throw new AiError("boom");
    if (req.name === "brief")
      return {
        says: ["Your sharp hours: start with the bank."],
        notes: [
          { ref: "b1.1", text: "Moved 3 times. Smaller first step?" },
          { ref: "b99", text: "made up" },
        ],
        patterns: [],
      } as z.infer<S>;
    if (req.name === "start_here") return { step: "Open the bank's app" } as z.infer<S>;
    return { date: "2026-12-08", time: "19:00" } as z.infer<S>;
  }
}

const ALLOWED = [8_400_001, 8_400_002, 8_400_003];
const NOW = new Date("2026-12-04T10:00:00Z");
const backend = new FakeBackend();
const t = createTestApi(ALLOWED, NOW, {
  ai: new AiProvider(backend, { smart: "smart-1", fast: "fast-1" }),
  aiCap: 3,
});
const off = createTestApi(ALLOWED, NOW);
afterAll(() => Promise.all([t.close(), off.close()]));
beforeEach(() => {
  backend.sent = [];
  backend.fail = false;
});

const briefBody = {
  blocks: [
    {
      id: "item-a",
      loop: "Admin",
      touched: NOW.getTime() - 2 * 86_400_000,
      lines: [{ id: "line-1", text: "[ ] call the bank", postpones: 3 }],
    },
  ],
  memory: ["sharp before noon"],
  oneThing: null,
};

describe("AI", () => {
  it("keeps the brief off until the user turns it on", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    expect((await t.call(cookie, "GET", "/me")).body).toMatchObject({
      aiBrief: false,
      aiProvider: "fake · smart-1 / fast-1",
    });
    expect((await t.call(cookie, "POST", "/ai/brief", briefBody)).body).toEqual({
      brief: null,
      reason: "off",
    });
    expect(backend.sent).toHaveLength(0);
  });

  it("builds the brief on the smart model, maps refs back and reuses it for 30 minutes", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    await t.call(cookie, "PATCH", "/me", { aiBrief: true });
    const res = await t.call(cookie, "POST", "/ai/brief", briefBody);
    expect(res.body.brief).toEqual({
      says: ["Your sharp hours: start with the bank."],
      notes: [{ itemId: "item-a", lineId: "line-1", text: "Moved 3 times. Smaller first step?" }],
      patterns: [],
      at: NOW.getTime(),
    });
    expect(backend.sent[0]!.model).toBe("smart-1");
    expect(backend.sent[0]!.user).not.toContain("item-a");
    expect((await t.call(cookie, "POST", "/ai/brief", briefBody)).body.brief.at).toBe(
      NOW.getTime(),
    );
    expect(backend.sent).toHaveLength(1);
    expect((await t.call(cookie, "GET", "/ai/usage")).body).toEqual({ used: 1, cap: 3 });
  });

  it("answers start here and fuzzy dates on the fast model, from cache the second time", async () => {
    const cookie = await t.login(ALLOWED[1]!);
    const step = await t.call(cookie, "POST", "/ai/start-here", { task: "sort out the bank" });
    expect(step.body).toEqual({ step: "Open the bank's app" });
    await t.call(cookie, "POST", "/ai/start-here", { task: "sort out the bank" });
    const date = await t.call(cookie, "POST", "/ai/date", { text: "next tuesday evening" });
    // Asked in UTC: 19:00 on the 8th.
    expect(date.body).toEqual({ at: Date.UTC(2026, 11, 8, 19) });
    expect(backend.sent.map((r) => r.model)).toEqual(["fast-1", "fast-1"]);
  });

  it("stops at the daily cap and reports failures without throwing", async () => {
    const cookie = await t.login(ALLOWED[2]!);
    backend.fail = true;
    expect((await t.call(cookie, "POST", "/ai/start-here", { task: "a" })).body).toEqual({
      step: null,
      reason: "error",
    });
    backend.fail = false;
    await t.call(cookie, "POST", "/ai/start-here", { task: "b" });
    await t.call(cookie, "POST", "/ai/start-here", { task: "c" });
    expect((await t.call(cookie, "POST", "/ai/start-here", { task: "d" })).body).toEqual({
      step: null,
      reason: "cap",
    });
    expect(backend.sent).toHaveLength(3);
    expect((await t.call(cookie, "GET", "/ai/usage")).body).toEqual({ used: 3, cap: 3 });
  });

  it("says unavailable when the server has no AI, and validates input", async () => {
    const cookie = await off.login(ALLOWED[0]!);
    expect((await off.call(cookie, "POST", "/ai/date", { text: "soon" })).body).toEqual({
      at: null,
      reason: "unavailable",
    });
    expect((await off.call(cookie, "POST", "/ai/date", { text: "" })).status).toBe(400);
  });
});
