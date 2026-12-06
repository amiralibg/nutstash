import type { Validator } from "@wisp/canvas-core";

/** Accepts any object as item data. */
export function anyData<D extends object>(): Validator<D> {
  return {
    "~standard": {
      version: 1,
      vendor: "wisp",
      validate: (v) =>
        typeof v === "object" && v !== null
          ? { value: v as D }
          : { issues: [{ message: "expected an object" }] },
    },
  };
}
