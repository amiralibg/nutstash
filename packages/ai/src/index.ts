import { AnthropicBackend } from "./anthropic.js";
import { OpenAiCompatibleBackend } from "./openai-compatible.js";
import { AiProvider } from "./provider.js";

export { AnthropicBackend } from "./anthropic.js";
export { OpenAiCompatibleBackend } from "./openai-compatible.js";
export { AiProvider } from "./provider.js";
export { WhisperTranscriber, type Transcriber } from "./transcribe.js";
export * from "./prompt.js";
export * from "./types.js";

export type AiModels = { smart: string; fast: string };

export type AiConfig =
  | { provider: "none" }
  | { provider: "anthropic"; apiKey: string; models: AiModels }
  | { provider: "openai"; baseUrl: string; apiKey: string | undefined; models: AiModels };

/** Returns undefined when AI is turned off: every feature must work without it. */
export function createAiProvider(config: AiConfig): AiProvider | undefined {
  switch (config.provider) {
    case "none":
      return undefined;
    case "anthropic":
      return new AiProvider(new AnthropicBackend(config.apiKey), config.models);
    case "openai":
      return new AiProvider(
        new OpenAiCompatibleBackend(config.baseUrl, config.apiKey),
        config.models,
      );
  }
}
