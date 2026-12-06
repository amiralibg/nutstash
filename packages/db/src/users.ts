import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "./client.js";
import { areas, users } from "./schema.js";

/** Seeded for every new user. Users can rename, add and archive them. */
export const DEFAULT_AREAS = [
  { name: "Inbox", emoji: "📥" },
  { name: "Work", emoji: "💼" },
  { name: "Life", emoji: "🏠" },
  { name: "Health", emoji: "🌱" },
  { name: "Admin", emoji: "🗂" },
] as const;

export type TelegramProfile = { telegramId: number; firstName: string };

/**
 * Find the user for a Telegram account, creating it with the default areas on first contact.
 * Concurrent first messages are safe: the unique telegram_id decides who creates the row.
 */
export async function ensureUser(db: Db, profile: TelegramProfile, defaultTimezone: string) {
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(users)
      .values({ ...profile, timezone: defaultTimezone })
      .onConflictDoNothing({ target: users.telegramId })
      .returning();

    if (!created) {
      const [existing] = await tx
        .select()
        .from(users)
        .where(eq(users.telegramId, profile.telegramId));
      if (!existing) throw new Error(`User ${profile.telegramId} vanished during ensureUser`);
      return { user: existing, isNew: false };
    }

    await tx
      .insert(areas)
      .values(DEFAULT_AREAS.map((area, sort) => ({ ...area, sort, userId: created.id })));
    return { user: created, isNew: true };
  });
}

export type OwnerProfile = { email: string; firstName: string };

/**
 * The owner's account for email sign-in. On first sign-in it takes over the account of
 * `linkTelegramId` (the first allowed Telegram user) if that exists and has no email yet,
 * so the owner keeps their v0.1 data; otherwise it creates a fresh user with the default areas.
 */
export async function ensureOwner(
  db: Db,
  profile: OwnerProfile,
  defaultTimezone: string,
  linkTelegramId?: number,
) {
  return db.transaction(async (tx) => {
    const [byEmail] = await tx.select().from(users).where(eq(users.email, profile.email));
    if (byEmail) return { user: byEmail, isNew: false };
    if (linkTelegramId !== undefined) {
      const [linked] = await tx
        .update(users)
        .set({ email: profile.email })
        .where(and(eq(users.telegramId, linkTelegramId), isNull(users.email)))
        .returning();
      if (linked) return { user: linked, isNew: false };
    }
    const [created] = await tx
      .insert(users)
      .values({ email: profile.email, firstName: profile.firstName, timezone: defaultTimezone })
      .returning();
    await tx
      .insert(areas)
      .values(DEFAULT_AREAS.map((area, sort) => ({ ...area, sort, userId: created!.id })));
    return { user: created!, isNew: true };
  });
}
