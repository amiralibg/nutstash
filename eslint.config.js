import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      "**/.turbo/**",
      "**/src-tauri/target/**",
      "**/src-tauri/gen/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: [
      "apps/web/**/*.{ts,tsx}",
      "apps/canvas-playground/**/*.{ts,tsx}",
      "packages/canvas-react/**/*.{ts,tsx}",
    ],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ["packages/canvas-core/**/*.ts"],
    languageOptions: { globals: { ...globals.browser } },
  },
  // Engine boundaries (canvas plan, section 5). scripts/check-boundaries.mjs checks the
  // package.json side of the same rule in CI.
  {
    files: ["packages/canvas-core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@wisp/*"], message: "canvas-core imports nothing from the repo." },
            {
              group: ["react", "react-dom", "react/*"],
              message: "canvas-core is framework-agnostic.",
            },
            { group: ["../../*"], message: "Stay inside the package." },
          ],
        },
      ],
    },
  },
  {
    files: ["packages/canvas-react/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@wisp/*", "!@wisp/canvas-core"],
              message: "canvas-react imports only canvas-core.",
            },
            { group: ["../../*"], message: "Stay inside the package." },
          ],
        },
      ],
    },
  },
  {
    files: ["packages/shared/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["@wisp/canvas-*"], message: "shared never imports the engine." }] },
      ],
    },
  },
  prettier,
);
