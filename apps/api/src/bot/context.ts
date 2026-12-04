import type { Db } from "@nutstash/db";
import type { users } from "@nutstash/db";
import type { Context } from "grammy";
import type { Logger } from "pino";

export type User = typeof users.$inferSelect;

export type BotDeps = {
  db: Db;
  logger: Logger;
  allowedTelegramIds: readonly number[];
  defaultTimezone: string;
  /** Injectable clock, so tests can check time windows such as Undo. */
  now?: () => Date;
};

export type BotContext = Context & {
  /** Set by the user middleware for every allowed sender. */
  user: User;
  deps: BotDeps;
};
