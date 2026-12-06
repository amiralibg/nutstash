import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  dts: true,
  platform: "browser",
  external: ["react", "react-dom", "react/jsx-runtime", "@wisp/canvas-core", "yjs"],
});
