import { eq } from "drizzle-orm";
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
