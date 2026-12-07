import { describe, expect, it } from "vitest";
import { prettyHotkey } from "./Capture.js";

describe("prettyHotkey", () => {
  it("uses symbols on macOS and words elsewhere", () => {
    expect(prettyHotkey("Control+Alt+Space", true)).toBe("⌃⌥Space");
    expect(prettyHotkey("Control+Alt+Space", false)).toBe("Ctrl+Alt+Space");
    expect(prettyHotkey("CommandOrControl+Shift+K", true)).toBe("⌘⇧K");
  });
});
