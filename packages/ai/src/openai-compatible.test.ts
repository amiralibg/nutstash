import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAiCompatibleProvider } from "./openai-compatible.js";
import { AiError } from "./types.js";

const input = {
  text: "renew passport by friday",
  areas: ["Inbox", "Admin"],
  projects: [],
  now: "2026-12-04 (Friday) 10:00",
  timezone: "UTC",
};
const suggestion = {
  area: "Admin",
  project: null,
  title: "Renew passport",
  firstStep: "Find the renewal form online",
  estimateMinutes: 45,
  energy: "low",
  due: { date: "2026-12-11", time: null, kind: "deadline" },
};
const reply = (content: string, status = 200) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status }),
    );

afterEach(() => vi.restoreAllMocks());

describe("OpenAiCompatibleProvider", () => {
  const provider = new OpenAiCompatibleProvider("http://ollama:11434/v1/", undefined, "qwen3");

  it("sends only the minimal context and parses the answer", async () => {
    const fetchMock = reply(JSON.stringify(suggestion));
    expect(await provider.triage(input)).toEqual(suggestion);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://ollama:11434/v1/chat/completions");
    const body = JSON.parse(String(init!.body));
    expect(body.model).toBe("qwen3");
    expect(body.messages[1].content).toContain("renew passport by friday");
    expect(body.response_format.type).toBe("json_schema");
    expect((init!.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it("accepts JSON wrapped in a code fence", async () => {
    reply("```json\n" + JSON.stringify(suggestion) + "\n```");
    expect((await provider.triage(input)).title).toBe("Renew passport");
  });

  it("rejects output that does not match the schema", async () => {
    reply(JSON.stringify({ ...suggestion, energy: "extreme" }));
    await expect(provider.triage(input)).rejects.toBeInstanceOf(AiError);
  });

  it("reports HTTP errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 401 }));
    await expect(provider.triage(input)).rejects.toThrow(/401/);
  });
});

describe("split", () => {
  it("returns the suggested steps", async () => {
    reply(JSON.stringify({ steps: ["Open the doc", "Write the title"] }));
    const provider = new OpenAiCompatibleProvider("http://x/v1", "k", "m");
    expect(await provider.split({ title: "Write report", firstStep: null })).toEqual({
      steps: ["Open the doc", "Write the title"],
    });
  });
});
