import { EnvError } from "@nutstash/shared";
import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

describe("api env", () => {
  it("requires a postgres DATABASE_URL", () => {
    expect(() => loadEnv({})).toThrow(EnvError);
    expect(() => loadEnv({ DATABASE_URL: "mysql://x@y/z" })).toThrow(/DATABASE_URL/);
    expect(loadEnv({ DATABASE_URL: "postgres://u:p@postgres:5432/db" }).PORT).toBe(8000);
  });
});
