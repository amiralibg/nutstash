import { describe, expect, it } from "vitest";
import { z } from "zod";
import { EnvError, parseEnv } from "./env.js";

const schema = z.object({
  PORT: z.coerce.number().int().default(8000),
  BOT_TOKEN: z.string().min(1),
});

describe("parseEnv", () => {
  it("returns typed values with defaults applied", () => {
    expect(parseEnv(schema, { BOT_TOKEN: "abc" })).toEqual({ PORT: 8000, BOT_TOKEN: "abc" });
  });

  it("names every invalid variable in one error", () => {
    const error = (() => {
      try {
        parseEnv(schema, { PORT: "not-a-number" });
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(EnvError);
    const message = (error as EnvError).message;
    expect(message).toContain("PORT");
    expect(message).toContain("BOT_TOKEN");
    expect(message).toContain(".env.example");
  });

  it("treats empty strings as missing", () => {
    expect(() => parseEnv(schema, { BOT_TOKEN: "" })).toThrow(EnvError);
  });
});
