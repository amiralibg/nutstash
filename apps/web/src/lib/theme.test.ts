import { afterEach, describe, expect, it } from "vitest";
import { applyTheme, preferredTheme } from "./theme.js";

afterEach(() => localStorage.clear());

describe("theme", () => {
  it("is dark unless light was picked", () => {
    expect(preferredTheme()).toBe("dark");
    localStorage.setItem("wisp:theme", "light");
    applyTheme();
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
