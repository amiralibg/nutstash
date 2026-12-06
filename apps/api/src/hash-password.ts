// Prints an argon2id hash for OWNER_PASSWORD_HASH.
//   docker compose run --rm api node dist/hash-password.mjs
//   pnpm --filter @wisp/api hash-password
import { createInterface } from "node:readline/promises";
import { hashPassword } from "./auth/password.js";

const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
const password = await rl.question("Password (12+ characters): ");
rl.close();
if (password.length < 12) {
  console.error("Use at least 12 characters.");
  process.exit(1);
}
// Single quotes keep the $ signs literal in .env files and shells.
console.log(`OWNER_PASSWORD_HASH='${await hashPassword(password)}'`);
