import { afterEach, describe, expect, it, vi } from "vitest";
import { WhisperTranscriber } from "./transcribe.js";
import { AiError } from "./types.js";

afterEach(() => vi.restoreAllMocks());

describe("WhisperTranscriber", () => {
  it("posts the audio as multipart and returns the text", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ text: " call the bank at 3pm " }));
    const w = new WhisperTranscriber("https://api.openai.com/v1/", "sk-x", "whisper-1");
    expect(await w.transcribe(new Uint8Array([1, 2, 3]), "audio/ogg; codecs=opus")).toBe(
      "call the bank at 3pm",
    );
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect((init!.headers as Record<string, string>).authorization).toBe("Bearer sk-x");
    const form = init!.body as FormData;
    expect(form.get("model")).toBe("whisper-1");
    expect((form.get("file") as File).name).toBe("voice.ogg");
  });

  it("reports HTTP errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 500 }));
    const w = new WhisperTranscriber("http://whisper:8000/v1", undefined, "base");
    await expect(w.transcribe(new Uint8Array(), "audio/ogg")).rejects.toBeInstanceOf(AiError);
  });
});
