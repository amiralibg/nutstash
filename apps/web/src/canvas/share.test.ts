import { describe, expect, it } from "vitest";
import { shareText } from "./share.js";

describe("shareText", () => {
  it("joins text and link, without repeating the link", () => {
    expect(shareText({ title: "", text: "read later", url: "https://a.io/x" })).toBe(
      "read later\nhttps://a.io/x",
    );
    expect(shareText({ title: "", text: "see https://a.io/x", url: "https://a.io/x" })).toBe(
      "see https://a.io/x",
    );
  });

  it("sends a bare link for a title and link (it becomes a link card), else the title", () => {
    expect(shareText({ title: "A page", text: "", url: "" })).toBe("A page");
    expect(shareText({ title: "A page", text: "", url: "https://a.io" })).toBe("https://a.io");
  });
});
