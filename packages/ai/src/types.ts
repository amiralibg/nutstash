import { z } from "zod";

/**
 * Everything an AI provider receives. Deliberately small: the item's own text,
 * the names of the user's areas and projects, and today's date. Never other items,
 * notes, or who the user is. docs/ai-providers.md documents this contract.
 */
export type TriageInput = {
  text: string;
  areas: string[];
  projects: Array<{ name: string; area: string }>;
  /** Local date, weekday and time, e.g. "2026-12-04 (Friday) 10:00". */
  now: string;
  timezone: string;
};

export const triageSuggestionSchema = z.object({
  area: z.string().nullable().describe("One of the given area names, or null if unsure"),
  project: z.string().nullable().describe("One of the given project names, or null"),
  title: z.string().describe("The task as a short imperative phrase, in the user's language"),
  firstStep: z
    .string()
    .nullable()
    .describe("A concrete, tiny first physical action that takes under 5 minutes, or null"),
  estimateMinutes: z.number().int().nullable().describe("Realistic total minutes, or null"),
  energy: z.enum(["low", "med", "high"]).nullable(),
  due: z
    .object({
      date: z.string().describe("YYYY-MM-DD in the user's timezone"),
      time: z.string().nullable().describe("HH:MM 24h, or null for no specific time"),
      kind: z.enum(["soft", "deadline"]),
    })
    .nullable()
    .describe("Only when the text states or clearly implies a date"),
});

export type TriageSuggestion = z.infer<typeof triageSuggestionSchema>;

/** For "✂️ Too big": the task, plus the user's first step if they wrote one. */
export type SplitInput = { title: string; firstStep: string | null };

export const splitSuggestionSchema = z.object({
  steps: z
    .array(z.string())
    .describe("3 to 5 small, concrete steps in order, each doable in one sitting"),
});

export type SplitSuggestion = z.infer<typeof splitSuggestionSchema>;

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  triage(input: TriageInput, signal?: AbortSignal): Promise<TriageSuggestion>;
  split(input: SplitInput, signal?: AbortSignal): Promise<SplitSuggestion>;
}

export class AiError extends Error {
  override name = "AiError";
}
