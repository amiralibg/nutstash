import type { PgBoss } from "pg-boss";

/** Background jobs. The worker process runs them; the API only schedules. */
export const QUEUES = {
  /** Nightly: fold every canvas document's pending updates into its state. */
  compactCanvas: "compact-canvas",
  /** Every minute: send due reminders by web push and Telegram. */
  notify: "notify",
} as const;

/** Old v0.1 queues, removed on start so pg-boss stops scheduling them. */
export const RETIRED_QUEUES = ["triage-item", "drop-undo", "rituals-tick"] as const;

/** What the API and bot can put on the queue (more arrive with AI and notifications). */
export type JobQueue = Record<string, never>;

/** Idempotent: both processes call it on startup, whichever starts first wins. */
export async function ensureQueues(boss: PgBoss) {
  await boss.createQueue(QUEUES.compactCanvas, { retryLimit: 1, expireInSeconds: 600 });
  // No retries: the next minute's run picks up whatever this one missed.
  await boss.createQueue(QUEUES.notify, { retryLimit: 0, expireInSeconds: 50 });
  for (const q of RETIRED_QUEUES) {
    await boss.unschedule(q).catch(() => {});
  }
}

export function createJobQueue(_boss: PgBoss): JobQueue {
  return {};
}
