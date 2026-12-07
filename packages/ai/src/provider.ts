import {
  BRIEF_SYSTEM,
  briefUserMessage,
  DATE_SYSTEM,
  dateUserMessage,
  START_HERE_SYSTEM,
  startHereUserMessage,
} from "./prompt.js";
import {
  briefAiSchema,
  dateSchema,
  startHereSchema,
  type AiBackend,
  type BriefAiInput,
  type BriefAiOutput,
  type DateInput,
  type DateOutput,
  type StartHereInput,
  type StartHereOutput,
} from "./types.js";

/** The AI brain: the brief on the smart model, small lookups on the fast one. */
export class AiProvider {
  constructor(
    readonly backend: AiBackend,
    readonly models: { smart: string; fast: string },
  ) {}

  get name(): string {
    return this.backend.name;
  }

  /** "anthropic · claude-sonnet-5-5 / claude-haiku-5-5". */
  get label(): string {
    const { smart, fast } = this.models;
    return `${this.backend.name} · ${smart === fast ? smart : `${smart} / ${fast}`}`;
  }

  async brief(input: BriefAiInput, signal?: AbortSignal): Promise<BriefAiOutput> {
    const out = await this.backend.structured(
      {
        model: this.models.smart,
        name: "brief",
        system: BRIEF_SYSTEM,
        user: briefUserMessage(input),
        schema: briefAiSchema,
        effort: "medium",
      },
      signal,
    );
    // Models sometimes overshoot the counts the prompt asks for.
    return {
      says: out.says.slice(0, 3),
      notes: out.notes.slice(0, 4),
      patterns: out.patterns.slice(0, 2),
    };
  }

  startHere(input: StartHereInput, signal?: AbortSignal): Promise<StartHereOutput> {
    return this.backend.structured(
      {
        model: this.models.fast,
        name: "start_here",
        system: START_HERE_SYSTEM,
        user: startHereUserMessage(input),
        schema: startHereSchema,
        effort: "low",
      },
      signal,
    );
  }

  parseDate(input: DateInput, signal?: AbortSignal): Promise<DateOutput> {
    return this.backend.structured(
      {
        model: this.models.fast,
        name: "date",
        system: DATE_SYSTEM,
        user: dateUserMessage(input),
        schema: dateSchema,
        effort: "low",
      },
      signal,
    );
  }
}
