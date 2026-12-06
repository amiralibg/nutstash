import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { users } from "@wisp/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password.js";
import { createTestApi } from "./api-harness.js";

const ALLOWED = [8_600_001];
const EMAIL = "owner@example.com";
let t: ReturnType<typeof createTestApi>;

beforeAll(async () => {
  t = createTestApi(ALLOWED, new Date(), {
    owner: { email: EMAIL, passwordHash: await hashPassword("correct horse battery") },
    blobsDir: mkdtempSync(join(tmpdir(), "wisp-blobs-")),
  });
});
afterAll(() => t.close());

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

describe("owner sign-in", () => {
  it("advertises email sign-in and keeps the owner's Telegram account", async () => {
    const config = await (await t.app.request("/api/config")).json();
    expect(config).toMatchObject({ ownerLogin: true, botUsername: "b" });
    // The owner used the bot before: their Telegram account exists.
    const tg = await t.login(ALLOWED[0]!);
    const before = (await t.call(tg, "GET", "/me")).body;

    const res = await t.app.request(
      "/api/auth/password",
      json(
        { email: "Owner@Example.com", password: "correct horse battery" },
        { "x-forwarded-for": "1.1.1.1" },
      ),
    );
    expect(res.status).toBe(200);
    const me = (await res.json()) as { id: number };
    expect(me.id).toBe(before.id);
    const [row] = await t.db.select().from(users).where(eq(users.id, me.id));
    expect(row!.email).toBe(EMAIL);
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    expect((await t.call(cookie, "GET", "/me")).status).toBe(200);
  });

  it("refuses wrong passwords and rate-limits", async () => {
    const wrong = () =>
      t.app.request(
        "/api/auth/password",
        json({ email: EMAIL, password: "nope" }, { "x-forwarded-for": "2.2.2.2" }),
      );
    for (let i = 0; i < 5; i++) expect((await wrong()).status).toBe(401);
    expect((await wrong()).status).toBe(429);
    // Another address isn't blocked.
    const other = await t.app.request(
      "/api/auth/password",
      json({ email: EMAIL, password: "correct horse battery" }, { "x-forwarded-for": "3.3.3.3" }),
    );
    expect(other.status).toBe(200);
  });
});

describe("device pairing", () => {
  it("trades a code for a bearer token that works like a session, once", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    const { code } = (await t.call(cookie, "POST", "/devices/code")).body as { code: string };
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const paired = await t.app.request(
      "/api/devices/pair",
      json({ code: code.toLowerCase().replace("-", " "), name: "MacBook" }),
    );
    expect(paired.status).toBe(200);
    const { token, me } = (await paired.json()) as { token: string; me: { id: number } };
    expect(token).toMatch(/^wisp_/);
    const bearer = { authorization: `Bearer ${token}` };
    const viaToken = await t.app.request("/api/me", { headers: bearer });
    expect(((await viaToken.json()) as { id: number }).id).toBe(me.id);
    expect((await t.app.request("/api/devices/pair", json({ code, name: "again" }))).status).toBe(
      401,
    );

    const list = (await t.call(cookie, "GET", "/devices")).body as {
      devices: { id: number; name: string; lastSeenAt: string | null }[];
    };
    expect(list.devices[0]).toMatchObject({ name: "MacBook" });
    expect(list.devices[0]!.lastSeenAt).not.toBeNull();
    await t.call(cookie, "DELETE", `/devices/${list.devices[0]!.id}`);
    expect((await t.app.request("/api/me", { headers: bearer })).status).toBe(401);
    expect(
      (await t.app.request("/api/me", { headers: { authorization: "Bearer wisp_made_up" } }))
        .status,
    ).toBe(401);
  });
});

describe("blobs", () => {
  it("stores and serves image bytes to their owner only", async () => {
    const cookie = await t.login(ALLOWED[0]!);
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const put = await t.app.request("/api/blobs/abcdefgh-1234", {
      method: "PUT",
      headers: { cookie, "content-type": "image/png" },
      body: bytes,
    });
    expect(put.status).toBe(200);
    const got = await t.app.request("/api/blobs/abcdefgh-1234", { headers: { cookie } });
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(bytes);
    expect((await t.app.request("/api/blobs/abcdefgh-1234")).status).toBe(401);
    expect(
      (
        await t.app.request("/api/blobs/x", {
          method: "PUT",
          headers: { cookie, "content-type": "image/png" },
          body: bytes,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await t.app.request("/api/blobs/abcdefgh-9999", {
          method: "PUT",
          headers: { cookie, "content-type": "text/html" },
          body: bytes,
        })
      ).status,
    ).toBe(415);
  });
});
