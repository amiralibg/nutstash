import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "./client.js";

/** Apply pending migrations. Safe to run on every deploy; applied ones are skipped. */
export async function runMigrations(connectionString: string, migrationsFolder: string) {
  const { db, pool } = createDb(connectionString);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}
