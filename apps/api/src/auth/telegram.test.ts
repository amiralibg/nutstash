import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyLoginWidget } from "./telegram.js";

const TOKEN = "123456:TEST-token";
const now = new Date("2026-12-04T10:00:00Z");
const authDate = Math.floor(now.getTime() / 1000) - 60;

function signWidget(fields: Record<string, string | number>) {
  const dcs = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secret = createHash("sha256").update(TOKEN).digest();
  return { ...fields, hash: createHmac("sha256", secret).update(dcs).digest("hex") };
}

function signInitData(fields: Record<string, string>) {
  const params = new URLSearchParams(fields);
  const dcs = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  params.set("hash", createHmac("sha256", secret).update(dcs).digest("hex"));
  return params.toString();
}

describe("verifyLoginWidget", () => {
  const valid = signWidget({ id: 42, first_name: "Sam", username: "sam", auth_date: authDate });

  it("accepts a correctly signed, fresh payload", () => {
    expect(verifyLoginWidget(valid, TOKEN, now)).toEqual({
      id: 42,
      firstName: "Sam",
      username: "sam",
    });
  });

  it("rejects tampering", () => {
    expect(verifyLoginWidget({ ...valid, id: 43 }, TOKEN, now)).toBeUndefined();
  });

  it("rejects another bot's signature", () => {
    expect(verifyLoginWidget(valid, "999:other", now)).toBeUndefined();
  });

  it("rejects old payloads", () => {
    const tomorrow = new Date(now.getTime() + 2 * 86_400_000);
    expect(verifyLoginWidget(valid, TOKEN, tomorrow)).toBeUndefined();
  });
});
