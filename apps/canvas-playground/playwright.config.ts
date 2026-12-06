import { defineConfig } from "@playwright/test";

// Performance suite against the production build. Chromium only (CDP metrics).
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  reporter: process.env.CI
    ? [["list"], ["json", { outputFile: "test-results/perf.json" }]]
    : "list",
  use: { baseURL: "http://localhost:4180", viewport: { width: 1280, height: 800 } },
  webServer: {
    command: "pnpm build && pnpm preview",
    url: "http://localhost:4180",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
