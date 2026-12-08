import { describe, expect, it } from "vitest";
import { t } from "./index.js";

describe("t", () => {
  it("interpolates and escapes values", () => {
    expect(t("capture.saved", { title: "<b>x</b> & y" })).toBe(
      "☑️ Task saved: <b>&lt;b&gt;x&lt;/b&gt; &amp; y</b>",
    );
  });

  it("falls back to English for unknown languages", () => {
    expect(t("btn.undo", {}, "xx")).toBe("↩️ Undo");
  });
});
