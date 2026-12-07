// Entry point of the background worker: same image as the API, separate process.
import { createDb } from "@wisp/db";
import { CanvasService } from "./canvas/service.js";
import { ensureQueues, QUEUES } from "./jobs/queue.js";
import { createBoss, createLogger, readEnvOrExit } from "./runtime.js";

async function start() {
  const env = readEnvOrExit();
  const logger = createLogger(env, "worker");
  const { db, pool } = createDb(env.DATABASE_URL);
  const canvas = new CanvasService(db, logger);

  const boss = createBoss(env, "worker");
  boss.on("error", (err) => logger.error({ err }, "pg-boss error"));
  await boss.start();
  await ensureQueues(boss);

  // 03:30 UTC every night. Compaction also happens past 500 updates while in use.
  await boss.schedule(QUEUES.compactCanvas, "30 3 * * *");
  await boss.work(QUEUES.compactCanvas, async () => {
    const n = await canvas.compactAll();
    logger.info({ docs: n }, "canvas documents compacted");
  });
  logger.info("worker started");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "worker shutting down");
    await boss.stop({ graceful: true, timeout: 20_000 });
    canvas.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

start().catch((error: unknown) => {
  console.error("Worker failed to start:", error);
  process.exit(1);
});
