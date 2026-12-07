import type { AiProvider } from "@wisp/ai";
import type { Db, users } from "@wisp/db";
import type { Logger } from "pino";
import type { AiService } from "../ai/service.js";
import type { CanvasService } from "../canvas/service.js";
import type { JobQueue } from "../jobs/queue.js";

export type User = typeof users.$inferSelect;

export type WebDeps = {
  db: Db;
  logger: Logger;
  /** Null when Telegram is off (no TELEGRAM_BOT_TOKEN). */
  botToken: string | null;
  botUsername: string | null;
  allowedTelegramIds: readonly number[];
  /** Owner email sign-in (OWNER_EMAIL + OWNER_PASSWORD_HASH), or null. */
  owner?: { email: string; passwordHash: string } | null | undefined;
  /** Where image bytes are stored (BLOBS_DIR). */
  blobsDir?: string | undefined;
  defaultTimezone: string;
  sessionSecret: string;
  /** Secure cookies everywhere except plain-http local development. */
  secureCookies: boolean;
  /** Local development only: log in without Telegram. */
  devLogin: boolean;
  /** "anthropic · claude-sonnet-5-5 / claude-haiku-5-5", or null when AI is off on this server. */
  aiProvider: string | null;
  /** Background queue. */
  jobs?: JobQueue | undefined;
  /** The model provider, when AI is on. Calls go through `aiService`. */
  ai?: AiProvider | undefined;
  /** The brief, "start here" and fuzzy dates, with the per-user switches and the daily cap. */
  aiService?: AiService | undefined;
  /** VAPID public key when web push is on (VAPID_* set). */
  vapidPublicKey?: string | null | undefined;
  /** Canvas sync and derived data. */
  canvas?: CanvasService | undefined;
  now?: () => Date;
};

export type AppEnv = { Variables: { user: User; deps: WebDeps } };
