import { afterEach, describe, expect, it, vi } from "vitest";
import { AnthropicProvider } from "./anthropic.js";
import { AiError } from "./types.js";

const input = {
  text: "renew passport by friday",
  areas: ["Inbox", "Admin"],
  projects: [{ name: "Travel", area: "Life" }],
  now: "2026-12-04 (Friday) 10:00",
  timezone: "Europe/Berlin",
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
const message = (text: string, stop_reason = "end_turn") => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content: [{ type: "text", text }],
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 },
});
const mockApi = (body: object) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
    );

afterEach(() => vi.restoreAllMocks());

describe("AnthropicProvider", () => {
  const provider = new AnthropicProvider("sk-ant-test", "claude-haiku-5-5");

  it("asks for structured output at low effort and returns the parsed suggestion", async () => {
    const fetchMock = mockApi(message(JSON.stringify(suggestion)));
    expect(await provider.triage(input)).toEqual(suggestion);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/v1/messages");
    const body = JSON.parse(String(init!.body));
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.output_config.effort).toBe("low");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].content).toContain("Travel (Life)");
  });

  it("turns a refusal into an AiError", async () => {
    mockApi(message("", "refusal"));
    await expect(provider.triage(input)).rejects.toBeInstanceOf(AiError);
  });
});
