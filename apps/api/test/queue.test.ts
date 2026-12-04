import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createJobQueue, ensureQueues, QUEUES, type ItemJob } from "../src/jobs/queue.js";

const boss = new PgBoss({
  connectionString: inject("databaseUrl"),
  supervise: false,
  schedule: false,
});
beforeAll(async () => {
  await boss.start();
  await ensureQueues(boss);
  await ensureQueues(boss); // idempotent: api and worker both call it
});
afterAll(() => boss.stop({ graceful: false }));

describe("job queue", () => {
  it("delivers a triage job to a worker", async () => {
    const received = new Promise<ItemJob>((resolve) => {
      void boss.work<ItemJob>(QUEUES.triage, { pollingIntervalSeconds: 0.5 }, async ([job]) =>
        resolve(job!.data),
      );
    });
    await createJobQueue(boss).triageItem({ itemId: 1, userId: 2 });
    expect(await received).toEqual({ itemId: 1, userId: 2 });
  });

  it("delays the Undo cleanup by a minute", async () => {
    await createJobQueue(boss).dropUndo({ itemId: 3, userId: 2, chatId: 9, messageId: 8 });
    const [job] = await boss.fetch(QUEUES.dropUndo);
    expect(job).toBeUndefined(); // not due yet
  });
});
