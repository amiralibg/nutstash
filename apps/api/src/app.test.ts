import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("health", () => {
  it.each(["/health", "/api/health"])("GET %s returns ok", async (path) => {
    const res = await createApp().request(path);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("returns JSON 404 for unknown routes", async () => {
    const res = await createApp().request("/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });
});
