import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  customType,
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
  uuid,
} from "drizzle-orm/pg-core";

/** Raw bytes (Yjs updates and state). */
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength),
  fromDriver: (v) => new Uint8Array(v),
});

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
export const energyLevel = pgEnum("energy_level", ["low", "med", "high"]);
export const dueKind = pgEnum("due_kind", ["soft", "deadline"]);
export const projectStatus = pgEnum("project_status", ["active", "paused", "done"]);
export const ritualKind = pgEnum("ritual_kind", ["morning", "evening"]);

export const users = pgTable("users", {
  id: id(),
  /** Null for accounts that only sign in with email (the owner without Telegram). */
  telegramId: bigint({ mode: "number" }).unique(),
  /** The owner's login email (OWNER_EMAIL). */
  email: text().unique(),
  /** Set once the v0.1 data was laid out on the canvas (v0.2.0 migration). */
  canvasMigratedAt: timestamp({ withTimezone: true }),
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
  /** The AI brief: lines and notes from the smart model. Off until the user turns it on. */
  aiBrief: boolean().notNull().default(false),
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

// ---- Canvas (v0.2) ----

/** One Yjs document per canvas. `state` is the compacted update; newer ones are in canvas_updates. */
export const canvasDocs = pgTable(
  "canvas_docs",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: userId(),
    name: text().notNull().default("main"),
    state: bytea().notNull(),
    /** Highest update seq folded into `state`. */
    stateSeq: bigint({ mode: "number" }).notNull().default(0),
    /** Highest update seq stored. */
    seq: bigint({ mode: "number" }).notNull().default(0),
    /** Parsed lines, no Yjs: for AI and backups. Refreshed after 5 minutes of activity. */
    snapshotJson: jsonb(),
    snapshotAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("canvas_docs_user_name_idx").on(t.userId, t.name)],
);

/** Updates appended on every write; folded into canvas_docs.state past 500 or nightly. */
export const canvasUpdates = pgTable(
  "canvas_updates",
  {
    docId: uuid()
      .notNull()
      .references(() => canvasDocs.id, { onDelete: "cascade" }),
    seq: bigint({ mode: "number" }).notNull(),
    update: bytea().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.docId, t.seq] })],
);

/** Paired devices (desktop app, other browsers) with long-lived bearer tokens. */
export const devices = pgTable("devices", {
  id: id(),
  userId: userId(),
  name: text().notNull(),
  /** sha256 of the token; the token itself is shown once. */
  tokenHash: text().notNull().unique(),
  createdAt: createdAt(),
  lastSeenAt: timestamp({ withTimezone: true }),
});

/** Short pairing codes shown in Settings → Add a device. */
export const pairingCodes = pgTable("pairing_codes", {
  codeHash: text().primaryKey(),
  userId: userId(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

/** Image and file bytes stored on the blobs volume. */
export const blobs = pgTable("blobs", {
  key: text().primaryKey(),
  userId: userId(),
  mime: text().notNull(),
  size: integer().notNull(),
  createdAt: createdAt(),
});

/** Mirror of the canvas memory map, for AI. */
export const memoryEntries = pgTable(
  "memory_entries",
  {
    userId: userId(),
    id: text().notNull(),
    text: text().notNull(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.id] })],
);

/** Due lines derived from the canvas, recomputed within ~10 s of a change. */
export const reminders = pgTable(
  "reminders",
  {
    id: id(),
    userId: userId(),
    itemId: text().notNull(),
    lineId: text().notNull(),
    dueAt: timestamp({ withTimezone: true }).notNull(),
    label: text().notNull(),
    isTask: boolean().notNull(),
    /** A timer end rather than a line. */
    kind: text().notNull().default("line"),
  },
  (t) => [
    uniqueIndex("reminders_key").on(t.userId, t.itemId, t.lineId, t.dueAt),
    index("reminders_due_idx").on(t.dueAt),
  ],
);

/** AI answers worth reusing: the latest brief, "start here" steps, parsed dates. */
export const aiCache = pgTable(
  "ai_cache",
  {
    userId: userId(),
    kind: text().notNull(),
    key: text().notNull(),
    value: jsonb().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.kind, t.key] }),
    index("ai_cache_created_idx").on(t.createdAt),
  ],
);

/** Model calls per user per UTC day, for the daily cap. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    userId: userId(),
    day: date({ mode: "string" }).notNull(),
    calls: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

/** Where reminders go for each user. Off until turned on in Settings. */
export const notificationPrefs = pgTable("notification_prefs", {
  userId: integer()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  push: boolean().notNull().default(false),
  telegram: boolean().notNull().default(false),
  /** Reminders due before this aren't sent, so turning notifications on doesn't replay a backlog. */
  since: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Web push endpoints, one per browser or installed PWA. */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: id(),
  userId: userId(),
  endpoint: text().notNull().unique(),
  p256dh: text().notNull(),
  auth: text().notNull(),
  createdAt: createdAt(),
});

/**
 * One row per reminder per channel, written before sending: the unique key is what makes
 * "never the same reminder twice on one channel" hold. Telegram buttons carry the row id.
 */
export const notificationsSent = pgTable(
  "notifications_sent",
  {
    id: id(),
    userId: userId(),
    itemId: text().notNull(),
    lineId: text().notNull(),
    dueAt: timestamp({ withTimezone: true }).notNull(),
    channel: text().notNull(),
    sentAt: createdAt(),
  },
  (t) => [
    uniqueIndex("notifications_sent_key").on(t.userId, t.itemId, t.lineId, t.dueAt, t.channel),
    index("notifications_sent_at_idx").on(t.sentAt),
  ],
);
