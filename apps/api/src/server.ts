import { serve } from "@hono/node-server";
import { createAiProvider, WhisperTranscriber } from "@wisp/ai";
import { createDb } from "@wisp/db";
import { AiService } from "./ai/service.js";
import { createApp } from "./app.js";
import { migrateAllUsers } from "./canvas/migrate-legacy.js";
import { CanvasService } from "./canvas/service.js";
import { createBot } from "./bot/bot.js";
import { startPollingMode, startWebhookMode } from "./bot/setup.js";
import { aiConfig, vapidConfig, whisperConfig } from "./env.js";
import { createJobQueue, ensureQueues } from "./jobs/queue.js";
import { createBoss, createLogger, readEnvOrExit } from "./runtime.js";

async function start() {
  const env = readEnvOrExit();
  const logger = createLogger(env, "api");
  const { db, pool } = createDb(env.DATABASE_URL);

  const boss = createBoss(env, "api");
  boss.on("error", (err) => logger.error({ err }, "pg-boss error"));
  await boss.start();
  await ensureQueues(boss);

  const aiProvider = createAiProvider(aiConfig(env));
  const jobs = createJobQueue(boss);
  const canvas = new CanvasService(db, logger);
  const aiService = new AiService(db, aiProvider, env.AI_DAILY_CAP, logger);
  const whisper = whisperConfig(env);
  const transcriber = whisper
    ? new WhisperTranscriber(whisper.baseUrl, whisper.apiKey, whisper.model)
    : undefined;
  // Telegram is optional: the bot and Telegram login run only with a token.
  const bot = env.TELEGRAM_BOT_TOKEN
    ? createBot(env.TELEGRAM_BOT_TOKEN, {
        db,
        logger,
        allowedTelegramIds: env.ALLOWED_TELEGRAM_IDS,
        defaultTimezone: env.DEFAULT_TIMEZONE,
        jobs,
        ai: aiProvider,
        aiService,
        transcriber,
        canvas,
        blobsDir: env.BLOBS_DIR,
        publicUrl: env.PUBLIC_URL,
      })
    : null;

  await bot?.init(); // learns the bot's username for the Login Widget
  // Nightly: fold every document's pending updates into its state.
  const nightly = setInterval(
    () =>
      void Promise.all([
        canvas.compactAll().catch((err) => logger.error({ err }, "nightly compaction failed")),
        aiService.purge().catch((err) => logger.error({ err }, "AI cache purge failed")),
      ]),
    24 * 3600_000,
  );
  nightly.unref();
  const webhook = !!bot && env.TELEGRAM_MODE === "webhook";
  const app = createApp({
    ...(webhook &&
      bot &&
      env.TELEGRAM_WEBHOOK_SECRET && {
        telegram: { bot, webhookSecret: env.TELEGRAM_WEBHOOK_SECRET },
      }),
    web: {
      db,
      logger,
      botToken: env.TELEGRAM_BOT_TOKEN ?? null,
      botUsername: bot ? (bot.botInfo.username ?? "") : null,
      owner:
        env.OWNER_EMAIL && env.OWNER_PASSWORD_HASH
          ? { email: env.OWNER_EMAIL, passwordHash: env.OWNER_PASSWORD_HASH }
          : null,
      blobsDir: env.BLOBS_DIR,
      allowedTelegramIds: env.ALLOWED_TELEGRAM_IDS,
      defaultTimezone: env.DEFAULT_TIMEZONE,
      sessionSecret: env.SESSION_SECRET,
      secureCookies: env.NODE_ENV === "production",
      devLogin: env.NODE_ENV === "development",
      aiProvider: aiProvider?.label ?? null,
      ai: aiProvider,
      aiService,
      vapidPublicKey: vapidConfig(env)?.publicKey ?? null,
      jobs,
      canvas,
    },
  });

  // v0.2.0: everyone's v0.1 data moves onto their canvas once (guarded by canvas_migrated_at).
  void migrateAllUsers(db, canvas, logger).catch((err) =>
    logger.error({ err }, "canvas migration failed"),
  );

  const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
    logger.info({ port: info.port }, "api listening");
  });

  const setup = {
    publicUrl: env.PUBLIC_URL,
    webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
    logger,
  };
  if (bot) await (webhook ? startWebhookMode(bot, setup) : startPollingMode(bot, setup));
  else logger.info("telegram off (no TELEGRAM_BOT_TOKEN)");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    if (bot && !webhook) await bot.stop();
    server.close();
    canvas.close();
    await boss.stop({ graceful: false });
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

start().catch((error: unknown) => {
  console.error("Failed to start:", error);
  process.exit(1);
});
