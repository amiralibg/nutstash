import { defineConfig } from "tsdown";

// Workspace packages are bundled in; npm dependencies stay external and are
// installed in the production image.
export default defineConfig({
  entry: ["src/server.ts", "src/worker.ts", "src/migrate.ts", "src/hash-password.ts"],
  platform: "node",
  target: "node26",
  format: "esm",
  noExternal: [/^@wisp\//],
});
