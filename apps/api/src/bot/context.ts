import type { AiProvider } from "@nutstash/ai";
import type { Db } from "@nutstash/db";
import type { users } from "@nutstash/db";
import type { Context } from "grammy";
import type { Logger } from "pino";
import type { JobQueue } from "../jobs/queue.js";

export type User = typeof users.$inferSelect;

export type BotDeps = {
  db: Db;
  logger: Logger;
  allowedTelegramIds: readonly number[];
  defaultTimezone: string;
  /** Optional AI, for interactive suggestions such as splitting a task. */
  ai?: AiProvider | undefined;
  /** Background queue. Absent in tests that don't need it. */
  jobs?: JobQueue;
  /** Injectable clock, so tests can check time windows such as Undo. */
  now?: () => Date;
};

export type BotContext = Context & {
  /** Set by the user middleware for every allowed sender. */
  user: User;
  deps: BotDeps;
};
