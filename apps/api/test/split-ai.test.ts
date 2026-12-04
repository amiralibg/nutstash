import type { AiProvider } from "@nutstash/ai";
import { items, users } from "@nutstash/db";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nowCb } from "../src/bot/callbacks.js";
import { createTestBot } from "./harness.js";

const BASE = 7_500_000;
const split = vi.fn<AiProvider["split"]>();
const ai: AiProvider = { name: "fake", model: "m", triage: vi.fn(), split };
const t = createTestBot({ allowed: Array.from({ length: 10 }, (_, i) => BASE + i), ai });
afterAll(() => t.close());

let me = BASE;
beforeEach(() => {
  me++;
  t.clear();
  split.mockReset();
});

const itemsOf = async (tgId: number) => {
  const [user] = await t.db.select().from(users).where(eq(users.telegramId, tgId));
  return t.db.select().from(items).where(eq(items.userId, user!.id)).orderBy(asc(items.id));
};
const lastEdit = () => t.lastCall("editMessageText")!.payload;

describe("Too big with AI", () => {
  it("suggests steps and splits on confirm", async () => {
    split.mockResolvedValue({ steps: ["Open the doc", "Write <the> title"] });
    await t.sendText(me, "write report");
    const [parent] = await itemsOf(me);

    await t.press(me, nowCb.tooBig(parent!.id));
    expect(split).toHaveBeenCalledWith(
      { title: "write report", firstStep: null },
      expect.anything(),
    );
    expect(lastEdit().text).toContain("1. Open the doc\n2. Write &lt;the&gt; title");

    await t.press(me, nowCb.useSteps(parent!.id));
    const children = (await itemsOf(me)).filter((i) => i.parentId === parent!.id);
    expect(children.map((c) => c.title)).toEqual(["Open the doc", "Write <the> title"]);
  });

  it("falls back to asking when the AI fails", async () => {
    split.mockRejectedValue(new Error("down"));
    await t.sendText(me, "write report");
    const [parent] = await itemsOf(me);
    await t.press(me, nowCb.tooBig(parent!.id));
    expect(lastEdit().text).toContain("What's the tiniest first step?");
  });

  it("lets the user write their own steps instead", async () => {
    split.mockResolvedValue({ steps: ["a", "b"] });
    await t.sendText(me, "write report");
    const [parent] = await itemsOf(me);
    await t.press(me, nowCb.tooBig(parent!.id));
    await t.press(me, nowCb.ownSteps(parent!.id));
    await t.sendText(me, "my step");
    const children = (await itemsOf(me)).filter((i) => i.parentId === parent!.id);
    expect(children.map((c) => c.title)).toEqual(["my step"]);
  });
});
