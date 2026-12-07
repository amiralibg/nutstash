import type { AiProvider, Transcriber } from "@wisp/ai";
import type { AiService } from "../ai/service.js";
import type { Db } from "@wisp/db";
import type { users } from "@wisp/db";
import type { Context } from "grammy";
import type { Logger } from "pino";
import type { CanvasService } from "../canvas/service.js";
import type { JobQueue } from "../jobs/queue.js";

export type User = typeof users.$inferSelect;

export type BotDeps = {
  db: Db;
  logger: Logger;
  allowedTelegramIds: readonly number[];
  defaultTimezone: string;
  /** Optional AI, for interactive suggestions such as splitting a task. */
  ai?: AiProvider | undefined;
  /** Voice notes to text, when WHISPER_MODEL is set. */
  transcriber?: Transcriber | undefined;
  /** For the daily AI cap, which transcription counts against. */
  aiService?: AiService | undefined;
  /** Background queue. Absent in tests that don't need it. */
  jobs?: JobQueue;
  /** Canvas documents; captures go there for users on the canvas. */
  canvas?: CanvasService | undefined;
  /** Where photos and voice notes are stored. */
  blobsDir?: string | undefined;
  /** https origin, for "Open the canvas" buttons. */
  publicUrl?: string | undefined;
  /** Injectable clock, so tests can check time windows such as Undo. */
  now?: () => Date;
};

export type BotContext = Context & {
  /** Set by the user middleware for every allowed sender. */
  user: User;
  deps: BotDeps;
};
