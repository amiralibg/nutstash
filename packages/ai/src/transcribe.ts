import { z } from "zod";
import { AiError } from "./types.js";

const replySchema = z.object({ text: z.string() });

/** Turns a voice note into text. */
export interface Transcriber {
  readonly model: string;
  transcribe(audio: Uint8Array<ArrayBuffer>, mime: string, signal?: AbortSignal): Promise<string>;
}

const EXT: Record<string, string> = {
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/wav": "wav",
  "audio/webm": "webm",
};

/**
 * Any server with an OpenAI-compatible `/audio/transcriptions` endpoint: OpenAI Whisper,
 * Groq, a local whisper.cpp or faster-whisper server.
 */
export class WhisperTranscriber implements Transcriber {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string | undefined,
    readonly model: string,
  ) {}

  async transcribe(
    audio: Uint8Array<ArrayBuffer>,
    mime: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const type = mime.split(";")[0]!.trim();
    const form = new FormData();
    form.append("file", new Blob([audio], { type }), `voice.${EXT[type] ?? "ogg"}`);
    form.append("model", this.model);
    form.append("response_format", "json");
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {},
      body: form,
      signal: signal ?? AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new AiError(`Transcription answered ${res.status}: ${await res.text()}`);
    const parsed = replySchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new AiError("Transcription reply had no text");
    return parsed.data.text.trim();
  }
}
