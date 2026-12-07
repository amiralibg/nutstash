import { captureRequestSchema, type CaptureResponse } from "@wisp/shared";
import { Hono } from "hono";
import { captureInto, type CaptureInput, type CaptureResult } from "../canvas/capture.js";
import { bareUrl, fetchPreview } from "../canvas/link-preview.js";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

/**
 * The capture path for the share target and desktop quick capture: the same placement as
 * the bot (the `# Inbox` loop, newest on top, bursts joined). Cookie or device token.
 */
export const captureRoutes = new Hono<AppEnv>();
captureRoutes.use("/capture", requireUser);

captureRoutes.post("/capture", async (c) => {
  const deps = c.get("deps");
  if (!deps.canvas) return c.json({ error: "Not found" }, 404);
  const body = captureRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Nothing to capture" }, 400);
  const user = c.get("user");
  const req = body.data;
  const source = `${req.source}:${user.id}`;
  let input: CaptureInput;
  if (req.kind === "image") {
    input = {
      kind: "image",
      variants: req.variants,
      w: req.w,
      h: req.h,
      caption: req.caption,
      source,
    };
  } else {
    const url = bareUrl(req.text);
    const preview = url ? await fetchPreview(url) : null;
    input = preview
      ? { kind: "link", ...preview, source }
      : { kind: "text", text: req.text, source };
  }
  const now = (deps.now?.() ?? new Date()).getTime();
  const docId = await deps.canvas.docIdFor(user.id);
  let result: CaptureResult | null = null;
  await deps.canvas.change(docId, (doc) => {
    result = captureInto(doc, input, { now, timeZone: user.timezone });
  });
  const r = result as CaptureResult | null;
  if (!r) return c.json({ error: "Could not capture" }, 500);
  const out: CaptureResponse = {
    itemId: r.itemId,
    task: r.task,
    merged: r.merged,
    remembered: r.remembered,
    onlyMemory: r.onlyMemory,
  };
  return c.json(out);
});
