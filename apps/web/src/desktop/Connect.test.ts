import { describe, expect, it } from "vitest";
import { normalizeOrigin } from "./Connect.js";

describe("normalizeOrigin", () => {
  it("keeps only the origin and assumes https", () => {
    expect(normalizeOrigin("wisp.example.com")).toBe("https://wisp.example.com");
    expect(normalizeOrigin("https://wisp.example.com/canvas?x")).toBe("https://wisp.example.com");
    expect(normalizeOrigin("http://192.168.1.5:8080/")).toBe("http://192.168.1.5:8080");
    expect(normalizeOrigin("  ")).toBeNull();
    expect(normalizeOrigin("http://")).toBeNull();
  });
});
