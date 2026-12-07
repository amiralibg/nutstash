import { afterEach, describe, expect, it, vi } from "vitest";
import { createAiProvider } from "./index.js";
import { AiError } from "./types.js";

const reply = (content: string, status = 200) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status }),
    );

afterEach(() => vi.restoreAllMocks());

describe("OpenAI-compatible backend", () => {
  const ai = createAiProvider({
    provider: "openai",
    baseUrl: "http://ollama:11434/v1/",
    apiKey: undefined,
    models: { smart: "qwen3:14b", fast: "qwen3:4b" },
  })!;
  const dateInput = {
    text: "next tuesday evening",
    now: "2026-12-07 (Monday) 09:30",
    timezone: "UTC",
  };

  it("sends the request in chat-completions form and parses the answer", async () => {
    const fetchMock = reply(JSON.stringify({ date: "2026-12-15", time: "19:00" }));
    expect(await ai.parseDate(dateInput)).toEqual({ date: "2026-12-15", time: "19:00" });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://ollama:11434/v1/chat/completions");
    const body = JSON.parse(String(init!.body));
    expect(body.model).toBe("qwen3:4b");
    expect(body.messages[1].content).toContain("next tuesday evening");
    expect(body.response_format.type).toBe("json_schema");
    expect((init!.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it("accepts JSON wrapped in a code fence", async () => {
    reply('```json\n{"step":"Open the doc"}\n```');
    expect((await ai.startHere({ task: "write report", context: [] })).step).toBe("Open the doc");
  });

  it("rejects output that does not match the schema", async () => {
    reply(JSON.stringify({ date: 5 }));
    await expect(ai.parseDate(dateInput)).rejects.toBeInstanceOf(AiError);
  });

  it("reports HTTP errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 401 }));
    await expect(ai.parseDate(dateInput)).rejects.toThrow(/401/);
  });
});
