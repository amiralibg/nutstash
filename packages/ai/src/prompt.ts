import type { TriageInput } from "./types.js";

/** Stable instructions first, so providers that cache prefixes can reuse them. */
export const TRIAGE_SYSTEM = `You sort captured thoughts for a person with ADHD into a calm task system.

Rules:
- Pick an area and project only from the lists given. Use null when unsure; a wrong guess costs more than none.
- title: rewrite as a short imperative phrase. Keep names, numbers and links. Same language as the input.
- firstStep: the smallest concrete action to start, doable in under 5 minutes, e.g. "Open the PR and read the first comment". Null if the task already is that small.
- estimateMinutes: honest total time. Null if you can't tell.
- energy: low for admin and easy calls, high for deep focus or emotionally hard tasks.
- due: only from what the text says. "by/before/due" means deadline; other dates are soft. Resolve relative dates against the given current date.
- Never invent urgency.`;

export function triageUserMessage(input: TriageInput): string {
  const projects = input.projects.map((p) => `${p.name} (${p.area})`).join(", ") || "none";
  return [
    `Now: ${input.now}, timezone ${input.timezone}`,
    `Areas: ${input.areas.join(", ")}`,
    `Projects: ${projects}`,
    "",
    "Captured text:",
    input.text,
  ].join("\n");
}

export const SPLIT_SYSTEM = `You help a person with ADHD start a task that feels too big.
Break it into 3 to 5 concrete steps, in order. Each step is a short imperative phrase that names a physical action and fits in one sitting (ideally under 25 minutes). The first step must be tiny and obvious, e.g. "Open the doc and write the title". Same language as the task. No numbering, no commentary.`;

export function splitUserMessage(input: { title: string; firstStep: string | null }): string {
  return input.firstStep
    ? `Task: ${input.title}\nThey already thought of this first step: ${input.firstStep}`
    : `Task: ${input.title}`;
}
