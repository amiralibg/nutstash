import { afterEach, describe, expect, it } from "vitest";
import { trackInputMode } from "./input-mode.js";

describe("trackInputMode", () => {
  let stop = () => {};
  afterEach(() => stop());

  it("switches between keyboard and pointer, ignoring bare modifiers", () => {
    const root = document.documentElement;
    stop = trackInputMode(root);
    expect(root.dataset.input).toBeUndefined();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" }));
    expect(root.dataset.input).toBeUndefined();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    expect(root.dataset.input).toBe("keyboard");
    window.dispatchEvent(new Event("pointerdown"));
    expect(root.dataset.input).toBe("pointer");
  });
});
