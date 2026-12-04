import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { TRIAGE_SYSTEM, triageUserMessage } from "./prompt.js";
import { AiError, triageSuggestionSchema, type AiProvider, type TriageInput } from "./types.js";

export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic";
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = new Anthropic({
      apiKey,
      maxRetries: 2,
      timeout: 60_000,
      // Resolved per call, so tests can stub globalThis.fetch.
      fetch: (url, init) => globalThis.fetch(url, init),
    });
  }

  async triage(input: TriageInput, signal?: AbortSignal) {
    let response;
    try {
      response = await this.client.messages.parse(
        {
          model: this.model,
          max_tokens: 4096,
          // Classification: shallow thinking is enough and keeps it cheap and fast.
          output_config: { effort: "low", format: zodOutputFormat(triageSuggestionSchema) },
          system: [{ type: "text", text: TRIAGE_SYSTEM, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: triageUserMessage(input) }],
        },
        signal ? { signal } : undefined,
      );
    } catch (error) {
      // HTTP and network errors keep their SDK types (so callers can retry 429/5xx);
      // anything else means the reply was unusable, e.g. a refusal with no JSON.
      if (error instanceof Anthropic.APIError) throw error;
      throw new AiError(
        `Unusable reply: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (response.stop_reason === "refusal") throw new AiError("The model declined this item");
    if (!response.parsed_output) {
      throw new AiError(`No structured output (stop_reason: ${response.stop_reason})`);
    }
    return response.parsed_output;
  }
}
