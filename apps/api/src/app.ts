import { Hono } from "hono";

export function createApp() {
  const app = new Hono();

  // Root path for container healthchecks, /api path for checks through the proxy.
  const health = { status: "ok" } as const;
  app.get("/health", (c) => c.json(health));
  app.get("/api/health", (c) => c.json(health));

  app.notFound((c) => c.json({ error: "Not found" }, 404));

  return app;
}
