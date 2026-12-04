import type { AiProvider, TriageSuggestion } from "@nutstash/ai";
import { findArea, getItem, items, users } from "@nutstash/db";
import { desc, eq } from "drizzle-orm";
import pino from "pino";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cb } from "../src/bot/callbacks.js";
import type { DropUndoJob, ItemJob, JobQueue } from "../src/jobs/queue.js";
import { mergeSuggestion, runTriage, type JobDeps } from "../src/jobs/triage.js";
import { runDropUndo } from "../src/jobs/undo.js";
import { createTestBot } from "./harness.js";

const BASE = 7_300_000;
const enqueued: { triage: ItemJob[]; dropUndo: DropUndoJob[] } = { triage: [], dropUndo: [] };
const jobs: JobQueue = {
  triageItem: async (job) => void enqueued.triage.push(job),
  dropUndo: async (job) => void enqueued.dropUndo.push(job),
};
const now = new Date("2026-12-04T10:00:00Z");
const t = createTestBot({
  allowed: Array.from({ length: 20 }, (_, i) => BASE + i),
  now: () => now,
  jobs,
});
afterAll(() => t.close());

const suggestion: TriageSuggestion = {
  area: "admin",
  project: null,
  title: "Renew passport",
  firstStep: "Find the renewal form",
  estimateMinutes: 45,
  energy: "low",
  due: { date: "2026-12-11", time: null, kind: "deadline" },
};
const ai: AiProvider = {
  name: "fake",
  model: "fake-1",
  triage: vi.fn(async () => suggestion),
  split: vi.fn(async () => ({ steps: [] })),
};
const telegram = { editMessageText: vi.fn(), editMessageReplyMarkup: vi.fn() };
const deps: JobDeps = {
  db: t.db,
  logger: pino({ level: "silent" }),
  ai,
  telegram: telegram as never,
  now: () => now,
};

let me = BASE;
beforeEach(() => {
  me++;
  t.clear();
  enqueued.triage.length = 0;
  enqueued.dropUndo.length = 0;
  vi.clearAllMocks();
});

const userId = async (tgId: number) =>
  (await t.db.select().from(users).where(eq(users.telegramId, tgId)))[0]!.id;
const lastItem = async (tgId: number) =>
  (
    await t.db
      .select()
      .from(items)
      .where(eq(items.userId, await userId(tgId)))
      .orderBy(desc(items.id))
      .limit(1)
  )[0]!;

describe("capture enqueues background work", () => {
  it("queues triage and the Undo cleanup", async () => {
    await t.sendText(me, "renew passport");
    const item = await lastItem(me);
    expect(enqueued.triage).toEqual([{ itemId: item.id, userId: item.userId }]);
    expect(enqueued.dropUndo[0]).toMatchObject({ itemId: item.id, messageId: item.botMessageId });
  });

  it("skips AI triage when the user turned AI off", async () => {
    await t.sendText(me, "hello");
    await t.db.update(users).set({ aiEnabled: false }).where(eq(users.telegramId, me));
    enqueued.triage.length = 0;
    await t.sendText(me, "private thought");
    expect(enqueued.triage).toEqual([]);
  });
});

describe("runTriage", () => {
  it("fills gaps from the suggestion and refreshes the message", async () => {
    await t.sendText(me, "renew passport");
    const item = await lastItem(me);
    await runTriage(deps, { itemId: item.id, userId: item.userId });

    const admin = (await findArea(t.db, item.userId, "Admin"))!;
    const updated = (await getItem(t.db, item.userId, item.id))!;
    expect(updated).toMatchObject({
      title: "renew passport", // the user's words stay
      areaId: admin.id,
      firstStep: "Find the renewal form",
      estimateMin: 45,
      energy: "low",
      dueKind: "deadline",
      confirmed: false,
    });
    expect(updated.dueAt?.toISOString()).toBe("2026-12-11T23:59:00.000Z");
    expect(updated.aiSuggestion).toMatchObject({ model: "fake-1", title: "Renew passport" });

    const [, messageId, text] = telegram.editMessageText.mock.calls[0]!;
    expect(messageId).toBe(item.botMessageId);
    expect(text).toContain("🗂 Admin <i>(guessed)</i>");
    expect(text).toContain("👣 First step: Find the renewal form");
  });

  it("sends only the item text, area and project names, and the date", async () => {
    await t.sendText(me, "renew passport");
    const item = await lastItem(me);
    await runTriage(deps, { itemId: item.id, userId: item.userId });
    expect(vi.mocked(ai.triage).mock.calls[0]![0]).toEqual({
      text: "renew passport",
      areas: ["Inbox", "Work", "Life", "Health", "Admin"],
      projects: [],
      now: "2026-12-04 (Friday) 10:00",
      timezone: "UTC",
    });
  });

  it("never overrides what the user chose", async () => {
    await t.sendText(me, "renew passport #life ~10m");
    const item = await lastItem(me);
    await runTriage(deps, { itemId: item.id, userId: item.userId });
    const life = (await findArea(t.db, item.userId, "Life"))!;
    expect(await getItem(t.db, item.userId, item.id)).toMatchObject({
      areaId: life.id,
      estimateMin: 10,
      confirmed: true,
    });
  });

  it("does nothing when AI is off", async () => {
    await t.sendText(me, "x");
    const item = await lastItem(me);
    await runTriage({ ...deps, ai: undefined }, { itemId: item.id, userId: item.userId });
    expect((await getItem(t.db, item.userId, item.id))!.aiSuggestion).toBeNull();
  });
});

describe("mergeSuggestion", () => {
  it("ignores area and project names that do not exist", () => {
    const { patch } = mergeSuggestion(
      { confirmed: false } as never,
      { ...suggestion, area: "Space", project: "Mars", due: null },
      { areas: [{ id: 1, name: "Inbox" }], projects: [], timezone: "UTC", model: "m" },
    );
    expect(patch.areaId).toBeUndefined();
    expect(patch.projectId).toBeUndefined();
  });
});

describe("runDropUndo", () => {
  it("removes the Undo button after a minute", async () => {
    await t.sendText(me, "keep");
    const job = enqueued.dropUndo[0]!;
    await runDropUndo(deps, job);
    const [, , options] = telegram.editMessageReplyMarkup.mock.calls[0]!;
    expect(JSON.stringify(options)).not.toContain(cb.undo(job.itemId));
  });

  it("does nothing when the item was undone", async () => {
    await t.sendText(me, "oops");
    const job = enqueued.dropUndo[0]!;
    await t.press(me, cb.undo(job.itemId));
    await runDropUndo(deps, job);
    expect(telegram.editMessageReplyMarkup).not.toHaveBeenCalled();
  });
});
