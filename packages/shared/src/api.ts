// Shapes exchanged between the API and the web app. The API validates with these,
// and the web app gets its types from them.
import { z } from "zod";
import { MAX_DAILY_PICKS } from "./limits.js";

export const energySchema = z.enum(["low", "med", "high"]);

export const areaRefSchema = z.object({ id: z.number(), name: z.string(), emoji: z.string() });
export const projectRefSchema = z.object({ id: z.number(), name: z.string() });

export const itemKindSchema = z.enum(["task", "note"]);
export type ItemKind = z.infer<typeof itemKindSchema>;

export const taskSchema = z.object({
  id: z.number(),
  title: z.string(),
  rawText: z.string(),
  status: z.enum(["inbox", "next", "doing", "done", "dropped"]),
  kind: itemKindSchema,
  /** Free text kept with the item: the body of a note, context for a task. */
  notes: z.string().nullable(),
  archivedAt: z.string().nullable(),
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
  telegramId: z.number(),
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
  /** e.g. "anthropic · claude-haiku-5-5", or null when the server has AI off. */
  aiProvider: z.string().nullable(),
});
export type Me = z.infer<typeof meSchema>;

export const configSchema = z.object({
  botUsername: z.string(),
  devLogin: z.boolean(),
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
    kind: itemKindSchema,
    notes: z.string().max(20_000).nullable(),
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
  })
  .partial();
export type SettingsInput = z.infer<typeof settingsInputSchema>;
