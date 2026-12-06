import { createHash, randomBytes, randomInt } from "node:crypto";
import { devices, pairingCodes, users, type Db } from "@wisp/db";
import { and, eq, gt, lt } from "drizzle-orm";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
export const PAIRING_MINUTES = 10;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const normalise = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A short code to type on the new device, valid for 10 minutes. Shown as XXXX-XXXX. */
export async function createPairingCode(
  db: Db,
  userId: number,
  now = new Date(),
): Promise<{ code: string; expiresAt: Date }> {
  const raw = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  const expiresAt = new Date(now.getTime() + PAIRING_MINUTES * 60_000);
  await db.delete(pairingCodes).where(lt(pairingCodes.expiresAt, now));
  await db.insert(pairingCodes).values({ codeHash: sha256(raw), userId, expiresAt });
  return { code: `${raw.slice(0, 4)}-${raw.slice(4)}`, expiresAt };
}

/** Trades a pairing code for a long-lived device token (shown once, stored hashed). */
export async function pairDevice(
  db: Db,
  code: string,
  name: string,
  now = new Date(),
): Promise<{ token: string; userId: number } | null> {
  const hash = sha256(normalise(code));
  return db.transaction(async (tx) => {
    const [row] = await tx
      .delete(pairingCodes)
      .where(and(eq(pairingCodes.codeHash, hash), gt(pairingCodes.expiresAt, now)))
      .returning();
    if (!row) return null;
    const token = `wisp_${randomBytes(32).toString("base64url")}`;
    await tx
      .insert(devices)
      .values({
        userId: row.userId,
        name: name.slice(0, 80) || "Device",
        tokenHash: sha256(token),
      });
    return { token, userId: row.userId };
  });
}

/** The user behind a bearer token, touching last-seen at most every few minutes. */
export async function userForToken(db: Db, token: string, now = new Date()) {
  const [row] = await db
    .select({ user: users, deviceId: devices.id, lastSeenAt: devices.lastSeenAt })
    .from(devices)
    .innerJoin(users, eq(users.id, devices.userId))
    .where(eq(devices.tokenHash, sha256(token)));
  if (!row) return null;
  if (!row.lastSeenAt || now.getTime() - row.lastSeenAt.getTime() > 5 * 60_000) {
    await db.update(devices).set({ lastSeenAt: now }).where(eq(devices.id, row.deviceId));
  }
  return row.user;
}
