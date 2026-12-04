import { serve } from "@hono/node-server";
import { createDb } from "@nutstash/db";
import { EnvError } from "@nutstash/shared";
import pino from "pino";
import { createApp } from "./app.js";
import { createBot } from "./bot/bot.js";
import { startPollingMode, startWebhookMode } from "./bot/setup.js";
import { loadEnv, type Env } from "./env.js";

function readEnv(): Env {
  try {
    return loadEnv();
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

async function start() {
  const env = readEnv();
  const logger = pino({
    level: env.LOG_LEVEL,
    ...(env.NODE_ENV === "development" && { transport: { target: "pino-pretty" } }),
  });

  const { db, pool } = createDb(env.DATABASE_URL);
  const bot = createBot(env.TELEGRAM_BOT_TOKEN, {
    db,
    logger,
    allowedTelegramIds: env.ALLOWED_TELEGRAM_IDS,
    defaultTimezone: env.DEFAULT_TIMEZONE,
  });

  const webhook = env.TELEGRAM_MODE === "webhook";
  const app = createApp(
    webhook && env.TELEGRAM_WEBHOOK_SECRET
      ? { telegram: { bot, webhookSecret: env.TELEGRAM_WEBHOOK_SECRET } }
      : {},
  );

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
