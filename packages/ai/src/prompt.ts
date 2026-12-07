import type { BriefAiInput, DateInput, StartHereInput } from "./types.js";

/** Stable instructions first, so providers that cache prefixes can reuse them. */
export const BRIEF_SYSTEM = `You write the short brief at the top of a person's canvas. The person has ADHD; the canvas holds loose notes and tasks. The app already lists what is due, what is coming up and what is going quiet, so do not repeat those lists.

Write:
- says: up to 3 lines that help right now. Use the memory (how they like to work) and the time of day. Plain, warm, specific. No pep talk, no exclamation marks, no emoji.
- notes: up to 4 short notes beside specific blocks or lines, by ref. Only when you have something useful: a line moved many times ("Moved 4 times. Smaller first step?"), two lines that belong together, a block that looks finished.
- patterns: up to 2 things you notice across the canvas, e.g. "Calls keep getting moved; mornings go better for them." Only when the data shows it.

Rules:
- Empty arrays are fine and often right. Never invent urgency or deadlines.
- Write in the language the canvas is written in.
- Refer to items by their words, never by ref, in the text you write.`;

export function briefUserMessage(input: BriefAiInput): string {
  const out = [`Now: ${input.now}, timezone ${input.timezone}`];
  out.push(`Today's one thing: ${input.oneThing ?? "none"}`);
  out.push(
    "",
    "Memory:",
    ...(input.memory.length ? input.memory.map((m) => `- ${m}`) : ["(none)"]),
  );
  out.push("", "Canvas:");
  for (const b of input.blocks) {
    out.push(`[${b.ref}]${b.loop ? ` in "${b.loop}"` : ""}, untouched ${b.ageDays} d`);
    for (const l of b.lines) {
      const extra = [l.due && `due ${l.due}`, l.moved && `moved ${l.moved}×`].filter(Boolean);
      out.push(`  ${l.ref}: ${l.text}${extra.length ? ` (${extra.join(", ")})` : ""}`);
    }
  }
  return out.join("\n");
}

export const START_HERE_SYSTEM = `You help a person with ADHD start a task. Give the one first physical action that takes under 5 minutes and needs no decision, e.g. "Open the bank's website and log in". Short imperative phrase, same language as the task, no commentary.`;

export function startHereUserMessage(input: StartHereInput): string {
  return input.context.length
    ? `Task: ${input.task}\nNearby lines:\n${input.context.map((c) => `- ${c}`).join("\n")}`
    : `Task: ${input.task}`;
}

export const DATE_SYSTEM = `You turn a short time expression into a date and time. Resolve relative words against the given current date. "Evening" is 19:00, "morning" 09:00, "afternoon" 15:00, "noon" 12:00, "tonight" 20:00. If there is no date or time in it at all, return nulls.`;

export function dateUserMessage(input: DateInput): string {
  return `Now: ${input.now}, timezone ${input.timezone}\nExpression: ${input.text}`;
}
