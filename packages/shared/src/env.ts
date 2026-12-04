import type { z } from "zod";

export class EnvError extends Error {
  override name = "EnvError";
}

/**
 * Validate environment variables against a zod schema.
 * Empty strings count as unset, so `FOO=` in a .env file falls back to the default.
 * Throws one EnvError listing every problem, so a misconfigured container fails loudly.
 */
export function parseEnv<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined>,
): z.infer<S> {
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ""),
  );
  const result = schema.safeParse(cleaned);
  if (result.success) return result.data;

  const lines = result.error.issues.map((issue) => {
    const key = issue.path.join(".") || "(root)";
    return `  - ${key}: ${issue.message}`;
  });
  throw new EnvError(
    `Invalid configuration:\n${lines.join("\n")}\nSee .env.example for every variable and its meaning.`,
  );
}
