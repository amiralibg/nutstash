import { aiBriefRequestSchema, aiDateRequestSchema, aiStartHereRequestSchema } from "@wisp/shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

/** The AI brain. Every answer may be `null` with a reason; the app then uses its rules. */
export const aiRoutes = new Hono<AppEnv>();
aiRoutes.use(requireUser);

const bad = (message: string) => ({ error: message });

aiRoutes.get("/ai/usage", async (c) => {
  const ai = c.get("deps").aiService;
  if (!ai) return c.json({ used: 0, cap: 0 });
  return c.json(await ai.usage(c.get("user").id));
});

aiRoutes.post("/ai/brief", bodyLimit({ maxSize: 2 * 1024 * 1024 }), async (c) => {
  const body = aiBriefRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(bad("Invalid brief request"), 400);
  const ai = c.get("deps").aiService;
  if (!ai) return c.json({ brief: null, reason: "unavailable" });
  return c.json(await ai.brief(c.get("user"), body.data));
});

aiRoutes.post("/ai/start-here", async (c) => {
  const body = aiStartHereRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(bad("Send the task text"), 400);
  const ai = c.get("deps").aiService;
  if (!ai) return c.json({ step: null, reason: "unavailable" });
  return c.json(await ai.startHere(c.get("user"), body.data));
});

aiRoutes.post("/ai/date", async (c) => {
  const body = aiDateRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(bad("Send the date text"), 400);
  const ai = c.get("deps").aiService;
  if (!ai) return c.json({ at: null, reason: "unavailable" });
  return c.json(await ai.date(c.get("user"), body.data.text));
});
