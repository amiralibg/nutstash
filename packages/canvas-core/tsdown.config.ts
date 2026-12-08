import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/headless.ts", "src/awareness.ts"],
  format: "esm",
  dts: true,
  platform: "browser",
  external: ["yjs", "perfect-freehand", "rbush"],
});
