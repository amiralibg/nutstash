import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyInitData, verifyLoginWidget } from "./telegram.js";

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

describe("verifyInitData", () => {
  const user = JSON.stringify({ id: 42, first_name: "Sam", language_code: "fa" });
  const valid = signInitData({ user, auth_date: String(authDate), query_id: "AAE" });

  it("accepts correctly signed initData", () => {
    expect(verifyInitData(valid, TOKEN, now)).toEqual({
      id: 42,
      firstName: "Sam",
      languageCode: "fa",
    });
  });

  it("rejects a swapped user", () => {
    const forged = valid.replace(encodeURIComponent('"id":42'), encodeURIComponent('"id":43'));
    expect(verifyInitData(forged, TOKEN, now)).toBeUndefined();
  });

  it("rejects missing hash and garbage", () => {
    expect(verifyInitData("user=%7B%7D&auth_date=1", TOKEN, now)).toBeUndefined();
    expect(verifyInitData("", TOKEN, now)).toBeUndefined();
  });

  it("does not accept a Login Widget signature as initData", () => {
    const widget = signWidget({ id: 42, first_name: "Sam", auth_date: authDate });
    expect(
      verifyInitData(new URLSearchParams(widget as never).toString(), TOKEN, now),
    ).toBeUndefined();
  });
});
