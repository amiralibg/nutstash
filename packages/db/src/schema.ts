import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () => integer().primaryKey().generatedAlwaysAsIdentity();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const userId = () =>
  integer()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

export const itemStatus = pgEnum("item_status", ["inbox", "next", "doing", "done", "dropped"]);
export const itemSource = pgEnum("item_source", [
  "telegram",
  "forward",
  "web",
  "cli",
  "voice",
  "inline",
]);
/** A task can be done; a note is something to keep. Captures start as tasks. */
export const itemKind = pgEnum("item_kind", ["task", "note"]);
export const energyLevel = pgEnum("energy_level", ["low", "med", "high"]);
export const dueKind = pgEnum("due_kind", ["soft", "deadline"]);
export const projectStatus = pgEnum("project_status", ["active", "paused", "done"]);
export const ritualKind = pgEnum("ritual_kind", ["morning", "evening"]);

export const users = pgTable("users", {
  id: id(),
  telegramId: bigint({ mode: "number" }).notNull().unique(),
  firstName: text().notNull(),
  timezone: text().notNull(),
  /** False until the Mini App detects it or the user picks one. */
  timezoneConfirmed: boolean().notNull().default(false),
  language: text().notNull().default("en"),
  quietStart: time().notNull().default("23:00"),
  quietEnd: time().notNull().default("08:00"),
  morningAt: time().notNull().default("09:00"),
  eveningAt: time().notNull().default("21:30"),
  dailyPicks: smallint().notNull().default(3),
  aiEnabled: boolean().notNull().default(true),
  /** What the bot is waiting for in the next message, e.g. the steps of a split. */
  pendingAction: jsonb().$type<PendingAction>(),
  createdAt: createdAt(),
});

export type PendingAction =
  | { kind: "split"; itemId: number; expiresAt: string; suggested?: string[] }
  | { kind: "firstStep"; itemId: number; expiresAt: string }
  | { kind: "shutdown"; expiresAt: string }
  | { kind: "timezone"; expiresAt: string };

export const areas = pgTable(
  "areas",
  {
    id: id(),
    userId: userId(),
    name: text().notNull(),
    emoji: text().notNull(),
    /** Editable keyword rules used for triage without AI. */
    keywords: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    sort: smallint().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("areas_user_name_idx").on(t.userId, t.name)],
);

export const projects = pgTable(
  "projects",
  {
    id: id(),
    userId: userId(),
    areaId: integer()
      .notNull()
      .references(() => areas.id),
    name: text().notNull(),
    status: projectStatus().notNull().default("active"),
    keywords: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    githubRepo: text(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("projects_user_name_idx").on(t.userId, t.name)],
);

/** "Where I left off" history. The latest row is the current note. */
export const projectNotes = pgTable(
  "project_notes",
  {
    id: id(),
    userId: userId(),
    projectId: integer()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    body: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("project_notes_project_idx").on(t.projectId, t.createdAt)],
);

export type AiSuggestion = {
  areaId?: number;
  projectId?: number;
  title?: string;
  firstStep?: string;
  estimateMin?: number;
  energy?: "low" | "med" | "high";
  dueAt?: string;
  dueKind?: "soft" | "deadline";
  model: string;
};

export type SourceRef = {
  chatId?: number;
  messageId?: number;
  /** t.me link back to the original message, when Telegram gives us one. */
  url?: string;
  /** Name of the chat, channel or person the message was forwarded from. */
  fromName?: string;
};

export const items = pgTable(
  "items",
  {
    id: id(),
    userId: userId(),
    rawText: text().notNull(),
    title: text().notNull(),
    firstStep: text(),
    notes: text(),
    source: itemSource().notNull(),
    sourceRef: jsonb().$type<SourceRef>(),
    status: itemStatus().notNull().default("inbox"),
    kind: itemKind().notNull().default("task"),
    areaId: integer().references(() => areas.id, { onDelete: "set null" }),
    projectId: integer().references(() => projects.id, { onDelete: "set null" }),
    parentId: integer().references((): AnyPgColumn => items.id, {
      onDelete: "cascade",
    }),
    energy: energyLevel(),
    estimateMin: smallint(),
    dueAt: timestamp({ withTimezone: true }),
    dueKind: dueKind(),
    recurrence: text(),
    snoozedUntil: timestamp({ withTimezone: true }),
    skipCount: smallint().notNull().default(0),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    aiSuggestion: jsonb().$type<AiSuggestion>(),
    /** True once the user accepted or corrected the triage. */
    confirmed: boolean().notNull().default(false),
    /** The bot message that shows this item, for later edits. */
    botMessageId: integer(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    doneAt: timestamp({ withTimezone: true }),
    /** Put away: out of every list and the plan, kept as it was until restored. */
    archivedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("items_user_status_idx").on(t.userId, t.status),
    index("items_user_due_idx").on(t.userId, t.dueAt),
    index("items_parent_idx").on(t.parentId),
  ],
);

/** The picks for one day. Ignoring the morning brief still creates one. */
export const dayPlans = pgTable(
  "day_plans",
  {
    id: id(),
    userId: userId(),
    date: date().notNull(),
    energy: energyLevel(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("day_plans_user_date_idx").on(t.userId, t.date)],
);

export const dayPlanItems = pgTable(
  "day_plan_items",
  {
    planId: integer()
      .notNull()
      .references(() => dayPlans.id, { onDelete: "cascade" }),
    itemId: integer()
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    position: smallint().notNull(),
  },
  (t) => [primaryKey({ columns: [t.planId, t.itemId] })],
);

export const ritualLogs = pgTable(
  "ritual_logs",
  {
    id: id(),
    userId: userId(),
    kind: ritualKind().notNull(),
    date: date().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("ritual_logs_user_kind_date_idx").on(t.userId, t.kind, t.date)],
);

/** Manual wins. Done items count as wins without being copied here. */
export const wins = pgTable("wins", {
  id: id(),
  userId: userId(),
  text: text().notNull(),
  createdAt: createdAt(),
});

/**
 * Word counts learned from the user's own corrections, used to guess
 * area and project without AI. One row per word and destination.
 */
export const triageWords = pgTable(
  "triage_words",
  {
    userId: userId(),
    word: text().notNull(),
    areaId: integer()
      .notNull()
      .references(() => areas.id, { onDelete: "cascade" }),
    projectId: integer().references(() => projects.id, { onDelete: "cascade" }),
    count: integer().notNull().default(1),
  },
  (t) => [
    unique("triage_words_key").on(t.userId, t.word, t.areaId, t.projectId).nullsNotDistinct(),
  ],
);
