import { z } from "zod";
import { SPLIT_SYSTEM, splitUserMessage, TRIAGE_SYSTEM, triageUserMessage } from "./prompt.js";
import {
  AiError,
  splitSuggestionSchema,
  triageSuggestionSchema,
  type AiProvider,
  type SplitInput,
  type TriageInput,
} from "./types.js";

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

/**
 * Any server that speaks the OpenAI chat-completions format: OpenAI, OpenRouter,
 * Groq, a local Ollama or LM Studio. Uses JSON-schema output where supported.
 */
export class OpenAiCompatibleProvider implements AiProvider {
  readonly name = "openai-compatible";

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string | undefined,
    readonly model: string,
  ) {}

  triage(input: TriageInput, signal?: AbortSignal) {
    return this.structured(
      "triage",
      TRIAGE_SYSTEM,
      triageUserMessage(input),
      triageSuggestionSchema,
      signal,
    );
  }

  split(input: SplitInput, signal?: AbortSignal) {
    return this.structured(
      "split",
      SPLIT_SYSTEM,
      splitUserMessage(input),
      splitSuggestionSchema,
      signal,
    );
  }

  private async structured<S extends z.ZodType>(
    name: string,
    system: string,
    user: string,
    schema: S,
    signal?: AbortSignal,
  ): Promise<z.infer<S>> {
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.apiKey && { authorization: `Bearer ${this.apiKey}` }),
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name, strict: true, schema: z.toJSONSchema(schema) },
        },
      }),
      signal: signal ?? AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new AiError(`${this.baseUrl} answered ${res.status}: ${await res.text()}`);

    const content = completionSchema.parse(await res.json()).choices[0]!.message.content;
    if (!content) throw new AiError("Empty response");
    let json: unknown;
    try {
      // Some local models wrap JSON in a code fence.
      json = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch {
      throw new AiError(`Response was not JSON: ${content.slice(0, 200)}`);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success)
      throw new AiError(`Response did not match the schema: ${parsed.error.message}`);
    return parsed.data as z.infer<S>;
  }
}
