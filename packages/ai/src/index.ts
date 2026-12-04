import { AnthropicProvider } from "./anthropic.js";
import { OpenAiCompatibleProvider } from "./openai-compatible.js";
import type { AiProvider } from "./types.js";

export { AnthropicProvider } from "./anthropic.js";
export { OpenAiCompatibleProvider } from "./openai-compatible.js";
export { SPLIT_SYSTEM, splitUserMessage, TRIAGE_SYSTEM, triageUserMessage } from "./prompt.js";
export * from "./types.js";

export type AiConfig =
  | { provider: "none" }
  | { provider: "anthropic"; apiKey: string; model: string }
  | { provider: "openai"; baseUrl: string; apiKey: string | undefined; model: string };

/** Returns undefined when AI is turned off: every feature must work without it. */
export function createAiProvider(config: AiConfig): AiProvider | undefined {
  switch (config.provider) {
    case "none":
      return undefined;
    case "anthropic":
      return new AnthropicProvider(config.apiKey, config.model);
    case "openai":
      return new OpenAiCompatibleProvider(config.baseUrl, config.apiKey, config.model);
  }
}
