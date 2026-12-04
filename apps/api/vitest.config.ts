import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Same real-Postgres setup as packages/db.
    globalSetup: ["../../packages/db/test/global-setup.ts"],
    hookTimeout: 120_000,
  },
});
