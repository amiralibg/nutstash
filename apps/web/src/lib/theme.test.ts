import { describe, expect, it } from "vitest";
import { telegramThemeVars, withAlpha } from "./theme.js";

describe("telegramThemeVars", () => {
  it("maps Telegram's colours onto our neutral tokens and derives hairlines", () => {
    expect(
      telegramThemeVars({
        bg_color: "#17212b",
        text_color: "#f5f5f5",
        hint_color: "#708499",
        button_color: "#5288c1",
      }),
    ).toEqual({
      "--canvas": "#17212b",
      "--ink": "#f5f5f5",
      "--ink-3": "#708499",
      "--line": "rgb(245 245 245 / 0.1)",
      "--tint": "rgb(245 245 245 / 0.05)",
    });
  });

  it("keeps the amber accent: Telegram's button colour is not used", () => {
    expect(telegramThemeVars({ button_color: "#5288c1" })).toEqual({});
  });

  it("ignores malformed colours", () => {
    expect(withAlpha("blue", 0.1)).toBeUndefined();
  });
});
