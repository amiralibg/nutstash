import { serve } from "@hono/node-server";
import { EnvError } from "@nutstash/shared";
import pino from "pino";
import { createApp } from "./app.js";
import { loadEnv } from "./env.js";

function start() {
  let env;
  try {
    env = loadEnv();
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  const logger = pino({
    level: env.LOG_LEVEL,
    ...(env.NODE_ENV === "development" && { transport: { target: "pino-pretty" } }),
  });

  const server = serve({ fetch: createApp().fetch, port: env.PORT }, (info) => {
    logger.info({ port: info.port }, "api listening");
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, "shutting down");
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start();
