import { fileURLToPath } from "node:url";
import { runMigrations } from "./migrate.js";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. See .env.example.");
  process.exit(1);
}
await runMigrations(url, fileURLToPath(new URL("../migrations", import.meta.url)));
console.log("Migrations applied.");
