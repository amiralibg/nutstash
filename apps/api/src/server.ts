import { serve } from "@hono/node-server";
import { createAiProvider } from "@nutstash/ai";
import { createDb } from "@nutstash/db";
import { createApp } from "./app.js";
import { createBot } from "./bot/bot.js";
import { startPollingMode, startWebhookMode } from "./bot/setup.js";
import { aiConfig } from "./env.js";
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
  const bot = createBot(env.TELEGRAM_BOT_TOKEN, {
    db,
    logger,
    allowedTelegramIds: env.ALLOWED_TELEGRAM_IDS,
    defaultTimezone: env.DEFAULT_TIMEZONE,
    jobs,
    ai: aiProvider,
  });

  await bot.init(); // learns the bot's username for the Login Widget
  const ai = aiConfig(env);
  const webhook = env.TELEGRAM_MODE === "webhook";
  const app = createApp({
    ...(webhook &&
      env.TELEGRAM_WEBHOOK_SECRET && {
        telegram: { bot, webhookSecret: env.TELEGRAM_WEBHOOK_SECRET },
      }),
    web: {
      db,
      logger,
      botToken: env.TELEGRAM_BOT_TOKEN,
      botUsername: bot.botInfo.username ?? "",
      allowedTelegramIds: env.ALLOWED_TELEGRAM_IDS,
      defaultTimezone: env.DEFAULT_TIMEZONE,
      sessionSecret: env.SESSION_SECRET,
      secureCookies: env.NODE_ENV === "production",
      devLogin: env.NODE_ENV === "development",
      aiProvider: ai.provider === "none" ? null : `${ai.provider} · ${ai.model}`,
      ai: aiProvider,
      jobs,
    },
  });

  const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
    logger.info({ port: info.port }, "api listening");
  });

  const setup = {
    publicUrl: env.PUBLIC_URL,
    webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
    logger,
  };
  await (webhook ? startWebhookMode(bot, setup) : startPollingMode(bot, setup));

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    if (!webhook) await bot.stop();
    server.close();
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
