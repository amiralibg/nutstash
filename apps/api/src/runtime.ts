import { EnvError } from "@nutstash/shared";
import { PgBoss } from "pg-boss";
import pino from "pino";
import { loadEnv, type Env } from "./env.js";

/** Load env or exit with the list of problems. Shared by every entry point. */
export function readEnvOrExit(): Env {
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

export function createLogger(env: Env, name: string) {
  return pino({
    name,
    level: env.LOG_LEVEL,
    ...(env.NODE_ENV === "development" && { transport: { target: "pino-pretty" } }),
  });
}

/**
 * pg-boss on the app's own Postgres, so self-hosters need no Redis.
 * Only the worker supervises and runs cron; the API just sends jobs.
 */
export function createBoss(env: Env, role: "api" | "worker") {
  return new PgBoss({
    connectionString: env.DATABASE_URL,
    max: 5,
    supervise: role === "worker",
    schedule: role === "worker",
  });
}
