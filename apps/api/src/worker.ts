// Entry point of the background worker: same image as the API, separate process.
import { createAiProvider } from "@wisp/ai";
import { createDb } from "@wisp/db";
import { Api } from "grammy";
import { aiConfig } from "./env.js";
import { ensureQueues, QUEUES, type DropUndoJob, type ItemJob } from "./jobs/queue.js";
import { runTriage, type JobDeps } from "./jobs/triage.js";
import { runDropUndo } from "./jobs/undo.js";
import { runRitualsTick } from "./services/rituals.js";
import { createBoss, createLogger, readEnvOrExit } from "./runtime.js";

async function start() {
  const env = readEnvOrExit();
  const logger = createLogger(env, "worker");
  const { db, pool } = createDb(env.DATABASE_URL);
  const ai = createAiProvider(aiConfig(env));
  // Without a bot token there is nobody to message; Telegram calls are never made then.
  const deps: JobDeps = {
    db,
    logger,
    ai,
    telegram: new Api(env.TELEGRAM_BOT_TOKEN ?? "0:telegram-off"),
  };

  const boss = createBoss(env, "worker");
  boss.on("error", (err) => logger.error({ err }, "pg-boss error"));
  await boss.start();
  await ensureQueues(boss);

  await boss.work<ItemJob>(QUEUES.triage, async ([job]) => runTriage(deps, job!.data));
  await boss.work<DropUndoJob>(QUEUES.dropUndo, async ([job]) => runDropUndo(deps, job!.data));
  // Morning brief and evening shutdown: a cheap check every minute, per user timezone.
  if (env.TELEGRAM_BOT_TOKEN) {
    await boss.schedule(QUEUES.ritualsTick, "* * * * *");
    await boss.work(QUEUES.ritualsTick, async () => runRitualsTick(deps));
  } else await boss.unschedule(QUEUES.ritualsTick).catch(() => {});
  logger.info({ ai: ai ? `${ai.name}/${ai.model}` : "off" }, "worker started");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "worker shutting down");
    await boss.stop({ graceful: true, timeout: 20_000 });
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
