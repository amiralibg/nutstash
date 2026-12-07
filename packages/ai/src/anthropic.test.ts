import { afterEach, describe, expect, it, vi } from "vitest";
import { createAiProvider } from "./index.js";
import { AiError, type BriefAiInput } from "./types.js";

const briefInput: BriefAiInput = {
  now: "2026-12-07 (Monday) 09:30",
  timezone: "Europe/Berlin",
  memory: ["I'm sharp before noon"],
  oneThing: null,
  blocks: [
    {
      ref: "b1",
      loop: "Admin",
      ageDays: 4,
      lines: [{ ref: "b1.1", text: "[ ] call the bank", due: "2026-12-07 15:00", moved: 3 }],
    },
  ],
};
const message = (text: string, stop_reason = "end_turn") => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-sonnet-5-5",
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

describe("Anthropic backend", () => {
  const ai = createAiProvider({
    provider: "anthropic",
    apiKey: "sk-ant-test",
    models: { smart: "claude-sonnet-5-5", fast: "claude-haiku-5-5" },
  })!;

  it("runs the brief on the smart model with the canvas summary and trims overshoot", async () => {
    const out = {
      says: ["a", "b", "c", "d"],
      notes: [{ ref: "b1.1", text: "Moved 3 times. Smaller first step?" }],
      patterns: [],
    };
    const fetchMock = mockApi(message(JSON.stringify(out)));
    expect(await ai.brief(briefInput)).toEqual({ ...out, says: ["a", "b", "c"] });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/v1/messages");
    const body = JSON.parse(String(init!.body));
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });
    const user = body.messages[0].content as string;
    expect(user).toContain('[b1] in "Admin", untouched 4 d');
    expect(user).toContain("b1.1: [ ] call the bank (due 2026-12-07 15:00, moved 3×)");
    expect(user).toContain("- I'm sharp before noon");
  });

  it("runs small lookups on the fast model at low effort", async () => {
    const fetchMock = mockApi(message(JSON.stringify({ step: "Open the bank's app" })));
    expect(await ai.startHere({ task: "sort out the bank", context: [] })).toEqual({
      step: "Open the bank's app",
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body));
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.output_config.effort).toBe("low");
  });

  it("turns a refusal into an AiError", async () => {
    mockApi(message("", "refusal"));
    await expect(ai.parseDate({ text: "x", now: "", timezone: "UTC" })).rejects.toBeInstanceOf(
      AiError,
    );
  });

  it("labels the provider with both models", () => {
    expect(ai.label).toBe("anthropic · claude-sonnet-5-5 / claude-haiku-5-5");
  });
});
