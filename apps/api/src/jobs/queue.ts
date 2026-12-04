import type { PgBoss } from "pg-boss";
import { UNDO_WINDOW_MS } from "../bot/keyboards.js";

export type ItemJob = { itemId: number; userId: number };
export type DropUndoJob = ItemJob & { chatId: number; messageId: number };

export const QUEUES = {
  triage: "triage-item",
  dropUndo: "drop-undo",
  ritualsTick: "rituals-tick",
} as const;

/** What the API and bot can put on the queue. The worker process runs the jobs. */
export interface JobQueue {
  triageItem(job: ItemJob): Promise<void>;
  dropUndo(job: DropUndoJob): Promise<void>;
}

/** Idempotent: both processes call it on startup, whichever starts first wins. */
export async function ensureQueues(boss: PgBoss) {
  await boss.createQueue(QUEUES.triage, {
    retryLimit: 3,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 120,
  });
  await boss.createQueue(QUEUES.dropUndo, { retryLimit: 1, expireInSeconds: 30 });
  // A missed tick is harmless: the next one catches up within the ritual window.
  await boss.createQueue(QUEUES.ritualsTick, { retryLimit: 0, expireInSeconds: 50 });
}

export function createJobQueue(boss: PgBoss): JobQueue {
  return {
    async triageItem(job) {
      // One triage per item, even if a capture is retried.
      await boss.send(QUEUES.triage, job, { singletonKey: `item-${job.itemId}` });
    },
    async dropUndo(job) {
      await boss.send(QUEUES.dropUndo, job, { startAfter: Math.ceil(UNDO_WINDOW_MS / 1000) });
    },
  };
}
