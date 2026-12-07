// Shapes exchanged between the API and the web app. The API validates with these,
// and the web app gets its types from them.
import { z } from "zod";
import { MAX_DAILY_PICKS } from "./limits.js";

export const energySchema = z.enum(["low", "med", "high"]);

export const areaRefSchema = z.object({ id: z.number(), name: z.string(), emoji: z.string() });
export const projectRefSchema = z.object({ id: z.number(), name: z.string() });

export const taskSchema = z.object({
  id: z.number(),
  title: z.string(),
  rawText: z.string(),
  status: z.enum(["inbox", "next", "doing", "done", "dropped"]),
  firstStep: z.string().nullable(),
  estimateMin: z.number().nullable(),
  energy: energySchema.nullable(),
  dueAt: z.string().nullable(),
  dueKind: z.enum(["soft", "deadline"]).nullable(),
  skipCount: z.number(),
  confirmed: z.boolean(),
  tags: z.array(z.string()),
  source: z.string(),
  sourceUrl: z.string().nullable(),
  sourceFrom: z.string().nullable(),
  aiSuggested: z.boolean(),
  createdAt: z.string(),
  snoozedUntil: z.string().nullable(),
  doneAt: z.string().nullable(),
  area: areaRefSchema.nullable(),
  project: projectRefSchema.nullable(),
  parent: z.object({ id: z.number(), title: z.string() }).nullable(),
});
export type Task = z.infer<typeof taskSchema>;

export const nowSchema = z.object({
  task: taskSchema.nullable(),
  reasons: z.array(z.string()),
  plannedLeft: z.number(),
  energy: energySchema.nullable(),
});
export type NowResponse = z.infer<typeof nowSchema>;

export const meSchema = z.object({
  id: z.number(),
  telegramId: z.number().nullable(),
  firstName: z.string(),
  timezone: z.string(),
  timezoneConfirmed: z.boolean(),
  language: z.string(),
  morningAt: z.string(),
  eveningAt: z.string(),
  quietStart: z.string(),
  quietEnd: z.string(),
  dailyPicks: z.number(),
  aiEnabled: z.boolean(),
  /** The AI brief (lines and notes from the smart model). Off by default. */
  aiBrief: z.boolean(),
  /** e.g. "anthropic · claude-sonnet-5-5 / claude-haiku-5-5", or null when the server has AI off. */
  aiProvider: z.string().nullable(),
});
export type Me = z.infer<typeof meSchema>;

export const configSchema = z.object({
  /** Null when Telegram is off on this server. */
  botUsername: z.string().nullable(),
  devLogin: z.boolean(),
  /** Email and password sign-in for the owner. */
  ownerLogin: z.boolean().default(false),
});
export type PublicConfig = z.infer<typeof configSchema>;

export const snoozeOptionSchema = z.enum(["1h", "tonight", "tomorrow", "week"]);
export type SnoozeOption = z.infer<typeof snoozeOptionSchema>;

export const doneSchema = z.object({ task: taskSchema, parentDone: z.boolean() });

export const inboxSchema = z.object({
  items: z.array(taskSchema),
  areas: z.array(areaRefSchema),
  projects: z.array(projectRefSchema.extend({ areaId: z.number() })),
});
export type InboxResponse = z.infer<typeof inboxSchema>;

/** The Tasks screen: every open item (or recent done ones), with what's needed to edit them. */
export const itemsSchema = inboxSchema;
export type ItemsResponse = InboxResponse;

export const itemPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    areaId: z.number().int().positive(),
    projectId: z.number().int().positive().nullable(),
    estimateMin: z.number().int().min(1).max(1440).nullable(),
    energy: energySchema.nullable(),
    confirmed: z.boolean(),
    firstStep: z.string().trim().max(300).nullable(),
    dueAt: z.iso.datetime({ offset: true }).nullable(),
    dueKind: z.enum(["soft", "deadline"]).nullable(),
  })
  .partial();
export type ItemPatchInput = z.infer<typeof itemPatchSchema>;

export const todaySchema = z.object({
  picks: z.array(taskSchema),
  energy: energySchema.nullable(),
});
export type TodayResponse = z.infer<typeof todaySchema>;

export const projectSchema = z.object({
  id: z.number(),
  name: z.string(),
  status: z.enum(["active", "paused", "done"]),
  areaId: z.number(),
  keywords: z.array(z.string()),
  openCount: z.number(),
  lastNote: z.object({ body: z.string(), createdAt: z.string() }).nullable(),
});
export type Project = z.infer<typeof projectSchema>;

export const projectsSchema = z.object({
  projects: z.array(projectSchema),
  areas: z.array(areaRefSchema.extend({ keywords: z.array(z.string()) })),
});
export type ProjectsResponse = z.infer<typeof projectsSchema>;

const keywordsInput = z.array(z.string().trim().toLowerCase().min(1).max(40)).max(30);

export const projectInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  areaId: z.number().int().positive(),
  status: z.enum(["active", "paused", "done"]),
  keywords: keywordsInput,
});

export const areaInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  emoji: z.string().trim().min(1).max(8),
  keywords: keywordsInput,
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const settingsInputSchema = z
  .object({
    timezone: z.string().min(1),
    morningAt: hhmm,
    eveningAt: hhmm,
    quietStart: hhmm,
    quietEnd: hhmm,
    dailyPicks: z.number().int().min(1).max(MAX_DAILY_PICKS),
    aiEnabled: z.boolean(),
    aiBrief: z.boolean(),
  })
  .partial();
export type SettingsInput = z.infer<typeof settingsInputSchema>;

// ---- AI ----

/** The blocks the canvas already builds for the rule-based brief, sent for the AI brief. */
export const aiBriefRequestSchema = z.object({
  blocks: z
    .array(
      z.object({
        id: z.string().max(64),
        loop: z.string().max(200).nullable(),
        touched: z.number(),
        lines: z
          .array(
            z.object({
              id: z.string().max(64),
              text: z.string().max(4000),
              due: z.number().nullable().optional(),
              postpones: z.number().int().min(0).optional(),
            }),
          )
          .max(500),
      }),
    )
    .max(2000),
  memory: z.array(z.string().max(1000)).max(200),
  oneThing: z.string().max(1000).nullable(),
  /** Skip the 30-minute reuse window (still counts against the daily cap). */
  force: z.boolean().optional(),
});
export type AiBriefRequest = z.infer<typeof aiBriefRequestSchema>;

export const aiBriefSchema = z.object({
  says: z.array(z.string()),
  notes: z.array(z.object({ itemId: z.string(), lineId: z.string().nullable(), text: z.string() })),
  patterns: z.array(z.string()),
  /** When it was generated. */
  at: z.number(),
});
export type AiBrief = z.infer<typeof aiBriefSchema>;

/** Why there is no AI answer: AI is off on the server or for the user, the cap is hit, or it failed. */
export const aiUnavailableSchema = z.enum(["unavailable", "off", "cap", "error"]);
export type AiUnavailable = z.infer<typeof aiUnavailableSchema>;

export const aiBriefResponseSchema = z.object({
  brief: aiBriefSchema.nullable(),
  reason: aiUnavailableSchema.optional(),
});
export type AiBriefResponse = z.infer<typeof aiBriefResponseSchema>;

export const aiStartHereRequestSchema = z.object({
  task: z.string().trim().min(1).max(1000),
  context: z.array(z.string().max(1000)).max(20).default([]),
});
export const aiStartHereResponseSchema = z.object({
  step: z.string().nullable(),
  reason: aiUnavailableSchema.optional(),
});
export type AiStartHereResponse = z.infer<typeof aiStartHereResponseSchema>;

export const aiDateRequestSchema = z.object({ text: z.string().trim().min(1).max(200) });
export const aiDateResponseSchema = z.object({
  /** The instant, or null when the text holds no date. */
  at: z.number().nullable(),
  reason: aiUnavailableSchema.optional(),
});
export type AiDateResponse = z.infer<typeof aiDateResponseSchema>;

export const aiUsageSchema = z.object({ used: z.number(), cap: z.number() });
export type AiUsage = z.infer<typeof aiUsageSchema>;

// ---- Capture (share target, desktop quick capture) ----

const blobKey = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
/** Where a capture came from. Captures from one source within two minutes join one block. */
export const captureSourceSchema = z.enum(["share", "desktop", "web"]);

export const captureRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    text: z.string().trim().min(1).max(20_000),
    source: captureSourceSchema.default("share"),
  }),
  z.object({
    kind: z.literal("image"),
    variants: z
      .array(z.object({ px: z.number().int().positive(), key: blobKey }))
      .min(1)
      .max(3),
    w: z.number().positive().max(50_000),
    h: z.number().positive().max(50_000),
    caption: z.string().max(4000).default(""),
    source: captureSourceSchema.default("share"),
  }),
]);
export type CaptureRequest = z.input<typeof captureRequestSchema>;

export const captureResponseSchema = z.object({
  itemId: z.string(),
  task: z.boolean(),
  merged: z.boolean(),
  remembered: z.array(z.string()),
  onlyMemory: z.boolean(),
});
export type CaptureResponse = z.infer<typeof captureResponseSchema>;

// ---- Notifications ----

export const notificationSettingsSchema = z.object({
  push: z.object({
    /** The server has VAPID keys. */
    available: z.boolean(),
    enabled: z.boolean(),
    /** For PushManager.subscribe, when available. */
    vapidKey: z.string().nullable(),
  }),
  telegram: z.object({
    /** The bot is on and this account is linked to Telegram. */
    available: z.boolean(),
    enabled: z.boolean(),
  }),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const notificationPrefsInputSchema = z
  .object({ push: z.boolean(), telegram: z.boolean() })
  .partial();

export const pushSubscriptionInputSchema = z.object({
  endpoint: z.url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(500), auth: z.string().min(1).max(500) }),
});
