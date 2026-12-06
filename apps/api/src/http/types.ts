import type { AiProvider } from "@wisp/ai";
import type { Db, users } from "@wisp/db";
import type { Logger } from "pino";
import type { CanvasService } from "../canvas/service.js";
import type { JobQueue } from "../jobs/queue.js";

export type User = typeof users.$inferSelect;

export type WebDeps = {
  db: Db;
  logger: Logger;
  botToken: string;
  botUsername: string;
  allowedTelegramIds: readonly number[];
  defaultTimezone: string;
  sessionSecret: string;
  /** Secure cookies everywhere except plain-http local development. */
  secureCookies: boolean;
  /** Local development only: log in without Telegram. */
  devLogin: boolean;
  /** "anthropic · claude-haiku-5-5", or null when AI is off on this server. */
  aiProvider: string | null;
  /** Background queue, for AI triage of web captures. */
  jobs?: JobQueue | undefined;
  /** Optional AI for interactive suggestions (splitting a task). */
  ai?: AiProvider | undefined;
  /** Canvas sync and derived data. */
  canvas?: CanvasService | undefined;
  now?: () => Date;
};

export type AppEnv = { Variables: { user: User; deps: WebDeps } };
