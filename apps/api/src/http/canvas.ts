import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { fetchPreview } from "../canvas/link-preview.js";
import { migrateUser } from "../canvas/migrate-legacy.js";
import { CanvasError } from "../canvas/service.js";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

/**
 * Canvas sync over plain HTTP and SSE (works through any proxy):
 *   GET  /canvas                       → { id } of the user's canvas
 *   GET  /canvas/:id?since=<b64 sv>    → binary update with what the caller lacks
 *   GET  /canvas/:id/sv                → binary state vector
 *   POST /canvas/:id/updates           → body: binary update → { seq }
 *   GET  /canvas/:id/events            → SSE: event "update", data { seq, update (b64), clientId }
 */
export const canvasRoutes = new Hono<AppEnv>();
canvasRoutes.use("/canvas", requireUser);
canvasRoutes.use("/canvas/*", requireUser);

canvasRoutes.onError((err, c) => {
  if (err instanceof CanvasError) return c.json({ error: err.message }, err.status);
  throw err;
});

const service = (c: { get: (k: "deps") => AppEnv["Variables"]["deps"] }) => {
  const s = c.get("deps").canvas;
  if (!s) throw new CanvasError("Not found", 404);
  return s;
};

canvasRoutes.get("/canvas", async (c) => {
  const user = c.get("user");
  // Someone who arrives after the startup migration ran (a new account) gets moved over, or
  // gets the starter canvas, before their first look.
  if (!user.canvasMigratedAt) await migrateUser(c.get("deps").db, service(c), user.id);
  const id = await service(c).docIdFor(user.id);
  return c.json({ id });
});

canvasRoutes.get("/canvas/:id", async (c) => {
  const s = service(c);
  const id = c.req.param("id");
  await s.assertOwner(id, c.get("user").id);
  const since = c.req.query("since");
  const { update, seq } = await s.diff(id, since ? fromB64(since) : undefined);
  return c.body(Buffer.from(update), 200, {
    "content-type": "application/octet-stream",
    "x-canvas-seq": String(seq),
    "cache-control": "no-store",
  });
});

canvasRoutes.get("/canvas/:id/sv", async (c) => {
  const s = service(c);
  const id = c.req.param("id");
  await s.assertOwner(id, c.get("user").id);
  return c.body(Buffer.from(await s.stateVector(id)), 200, {
    "content-type": "application/octet-stream",
    "cache-control": "no-store",
  });
});

canvasRoutes.post("/canvas/:id/updates", async (c) => {
  const s = service(c);
  const id = c.req.param("id");
  await s.assertOwner(id, c.get("user").id);
  const body = new Uint8Array(await c.req.arrayBuffer());
  const seq = await s.append(id, body, c.req.header("x-client-id") ?? null);
  return c.json({ seq });
});

canvasRoutes.get("/canvas/:id/events", async (c) => {
  const s = service(c);
  const id = c.req.param("id");
  await s.assertOwner(id, c.get("user").id);
  // nginx: don't buffer the stream.
  c.header("x-accel-buffering", "no");
  c.header("cache-control", "no-store");
  return streamSSE(c, async (stream) => {
    const queue: string[] = [];
    let wake: (() => void) | null = null;
    const off = s.subscribe(id, (e) => {
      queue.push(JSON.stringify({ seq: e.seq, update: b64(e.update), clientId: e.clientId }));
      wake?.();
    });
    stream.onAbort(() => {
      off();
      wake?.();
    });
    await stream.writeSSE({ event: "ready", data: "{}" });
    while (!stream.aborted) {
      while (queue.length) await stream.writeSSE({ event: "update", data: queue.shift()! });
      // Wait for an update or send a keep-alive every 25 s.
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, 25_000).unref?.();
      });
      wake = null;
      if (!queue.length && !stream.aborted) await stream.writeSSE({ event: "ping", data: "" });
    }
    off();
  });
});

/** Title and Open Graph data for Add → Link. Fetched server-side with SSRF guards. */
canvasRoutes.get("/link-preview", requireUser, async (c) => {
  const url = c.req.query("url") ?? "";
  const preview = await fetchPreview(url);
  if (!preview) return c.json({ error: "Couldn't read that page" }, 422);
  return c.json(preview);
});
