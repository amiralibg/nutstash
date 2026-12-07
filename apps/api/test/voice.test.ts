import type { Transcriber } from "@wisp/ai";
import { users } from "@wisp/db";
import type { LineRecord } from "@wisp/shared";
import { eq } from "drizzle-orm";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Y from "yjs";
import { createTestBot } from "./harness.js";

class FakeWhisper implements Transcriber {
  readonly model = "whisper-1";
  heard: number[] = [];
  reply: string | Error = "call the bank @3pm";
  async transcribe(audio: Uint8Array<ArrayBuffer>): Promise<string> {
    this.heard.push(audio.byteLength);
    if (this.reply instanceof Error) throw this.reply;
    return this.reply;
  }
}

const ALLOWED = [7_800_001, 7_800_002];
const whisper = new FakeWhisper();
const t = createTestBot({
  allowed: ALLOWED,
  canvas: true,
  transcriber: whisper,
  blobsDir: await mkdtemp(join(tmpdir(), "wisp-voice-")),
});
afterAll(() => t.close());

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (String(url).includes("api.telegram.org/file/")) return new Response(new Uint8Array(7));
    throw new Error(`unexpected fetch ${String(url)}`);
  });
});

async function items(tg: number) {
  const [u] = await t.db.select().from(users).where(eq(users.telegramId, tg));
  const doc = await t.canvas!.doc(await t.canvas!.docIdFor(u!.id));
  return [...doc.getMap<Y.Map<unknown>>("items").values()].map((y) => ({
    type: y.get("type"),
    lines: (y.get("data") as Y.Map<unknown>).get("lines") as LineRecord[] | undefined,
  }));
}

async function onCanvas(tg: number) {
  await t.sendText(tg, "/help");
  await t.db
    .update(users)
    .set({ canvasMigratedAt: new Date(), timezone: "UTC" })
    .where(eq(users.telegramId, tg));
}

const voice = { voice: { file_id: "f", file_unique_id: "u", duration: 4, mime_type: "audio/ogg" } };

describe("voice notes", () => {
  it("are transcribed into a text capture, so @time makes a task", async () => {
    await onCanvas(ALLOWED[0]!);
    await t.sendMessage(ALLOWED[0]!, voice);
    expect(whisper.heard).toEqual([7]);
    const lines = (await items(ALLOWED[0]!)).flatMap((i) => i.lines?.map((l) => l.text) ?? []);
    expect(lines).toContain("[ ] call the bank @3pm");
    expect((await items(ALLOWED[0]!)).some((i) => i.type === "voice")).toBe(false);
  });

  it("stay playable voice items when transcription fails", async () => {
    await onCanvas(ALLOWED[1]!);
    whisper.reply = new Error("down");
    await t.sendMessage(ALLOWED[1]!, voice);
    expect((await items(ALLOWED[1]!)).some((i) => i.type === "voice")).toBe(true);
  });
});
