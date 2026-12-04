// Entry point for the one-shot `migrate` compose service.
import { fileURLToPath } from "node:url";
import { runMigrations } from "@nutstash/db";
import { EnvError } from "@nutstash/shared";
import { loadEnv } from "./env.js";

try {
  const env = loadEnv();
  // In the image, migrations sit next to dist/ (see docker/node.Dockerfile).
  const folder = fileURLToPath(new URL("../migrations", import.meta.url));
  await runMigrations(env.DATABASE_URL, folder);
  console.log("Migrations applied.");
} catch (error) {
  console.error(error instanceof EnvError ? error.message : error);
  process.exit(1);
}
