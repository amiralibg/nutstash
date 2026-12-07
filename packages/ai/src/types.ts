import { z } from "zod";

/** Which model a task runs on: `smart` for the brief, `fast` for small lookups. */
export type ModelSlot = "smart" | "fast";

/** One structured-output request, as a backend sees it. */
export interface StructuredRequest<S extends z.ZodType> {
  model: string;
  /** Short identifier of the task, used as the schema name. */
  name: string;
  system: string;
  user: string;
  schema: S;
  effort: "low" | "medium";
}

/** Talks to one API (Anthropic, an OpenAI-compatible server). */
export interface AiBackend {
  readonly name: string;
  structured<S extends z.ZodType>(
    req: StructuredRequest<S>,
    signal?: AbortSignal,
  ): Promise<z.infer<S>>;
}

/**
 * The canvas summary the brief is built from. docs/ai-providers.md documents this contract:
 * memory, line texts with their due times and postpone counts, loop names and ages. Never
 * images, the user's name or Telegram ID. Ids are replaced by short refs (`b3`, `b3.2`).
 */
export interface BriefAiInput {
  /** Local date, weekday and time, e.g. "2026-12-04 (Friday) 10:00". */
  now: string;
  timezone: string;
  memory: string[];
  oneThing: string | null;
  blocks: {
    ref: string;
    loop: string | null;
    /** Whole days since the block was last touched. */
    ageDays: number;
    lines: {
      ref: string;
      text: string;
      /** Local "YYYY-MM-DD HH:MM", or null. */
      due: string | null;
      moved: number;
    }[];
  }[];
}

export const briefAiSchema = z.object({
  says: z
    .array(z.string())
    .describe("At most 3 short lines for the top of the brief, each under 90 characters"),
  notes: z
    .array(
      z.object({
        ref: z.string().describe("A block ref (b3) or line ref (b3.2) from the canvas"),
        text: z.string().describe("A note shown beside it, under 70 characters"),
      }),
    )
    .describe("At most 4 notes beside specific items; only where they help"),
  patterns: z
    .array(z.string())
    .describe("At most 2 patterns you notice across the canvas, each under 110 characters"),
});
export type BriefAiOutput = z.infer<typeof briefAiSchema>;

export interface StartHereInput {
  /** The task line's text. */
  task: string;
  /** The block's other lines, for context. */
  context: string[];
}

export const startHereSchema = z.object({
  step: z.string().describe("One concrete physical first action that takes under 5 minutes"),
});
export type StartHereOutput = z.infer<typeof startHereSchema>;

export interface DateInput {
  /** What follows the `@`, e.g. "next tuesday evening". */
  text: string;
  now: string;
  timezone: string;
}

export const dateSchema = z.object({
  date: z.string().nullable().describe("YYYY-MM-DD in the user's timezone, or null if no date"),
  time: z.string().nullable().describe("HH:MM 24h, or null when no time is implied"),
});
export type DateOutput = z.infer<typeof dateSchema>;

export class AiError extends Error {
  override name = "AiError";
}
