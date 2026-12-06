#!/usr/bin/env node
// Checks the engine boundaries from docs/canvas-plan.md section 5 at the package level:
// canvas-core depends on nothing in the repo, canvas-react only on canvas-core, and shared
// never on the engine. ESLint checks the same rule per import.
import { readFileSync } from "node:fs";

const rules = {
  "packages/canvas-core": { allowed: [], runtime: ["yjs", "perfect-freehand", "rbush"] },
  "packages/canvas-react": { allowed: ["@wisp/canvas-core"] },
  "packages/shared": { forbidden: /^@wisp\/canvas-/ },
};

let failed = false;
for (const [dir, rule] of Object.entries(rules)) {
  const pkg = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.devDependencies };
  for (const name of Object.keys(deps)) {
    const internal = name.startsWith("@wisp/");
    if (rule.allowed && internal && !rule.allowed.includes(name)) {
      console.error(`${dir}: must not depend on ${name}`);
      failed = true;
    }
    if (rule.forbidden?.test(name)) {
      console.error(`${dir}: must not depend on ${name}`);
      failed = true;
    }
  }
  if (rule.runtime) {
    const extra = Object.keys(pkg.dependencies ?? {}).filter((d) => !rule.runtime.includes(d));
    if (extra.length) {
      console.error(
        `${dir}: runtime dependencies are limited to ${rule.runtime.join(", ")}; found ${extra.join(", ")}`,
      );
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log("Engine boundaries OK");
