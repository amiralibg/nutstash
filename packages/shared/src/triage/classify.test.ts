import { describe, expect, it } from "vitest";
import { classify, tokenize, type LearnedWord } from "./classify.js";

const areas = [
  { id: 1, name: "Inbox", keywords: [] },
  { id: 2, name: "Work", keywords: ["standup", "deploy"] },
  { id: 3, name: "Life", keywords: [] },
  { id: 4, name: "Health", keywords: ["gym", "doctor"] },
];
const projects = [
  { id: 10, areaId: 2, name: "Billing", keywords: ["invoice service"] },
  { id: 11, areaId: 2, name: "Search", keywords: [] },
];
const learned = (rows: Array<[string, number, number | null, number]>): LearnedWord[] =>
  rows.map(([word, areaId, projectId, count]) => ({ word, areaId, projectId, count }));

describe("tokenize", () => {
  it("keeps significant words once", () => {
    expect(tokenize("Fix the flaky test, fix it TODAY 42 times")).toEqual([
      "fix",
      "flaky",
      "test",
      "times",
    ]);
  });
});

describe("classify", () => {
  const ctx = { areas, projects, learned: [] };

  it("matches a project by name, which also sets its area", () => {
    expect(classify("billing: retry webhooks", ctx)).toEqual({
      projectId: 10,
      areaId: 2,
      via: "rule",
    });
  });

  it("matches multi-word project keywords", () => {
    expect(classify("the invoice service is slow", ctx).projectId).toBe(10);
  });

  it("matches area keywords as whole words only", () => {
    expect(classify("book a doctor appointment", ctx)).toEqual({ areaId: 4, via: "rule" });
    expect(classify("deployment notes", ctx)).toEqual({});
  });

  it("returns nothing when there is no signal", () => {
    expect(classify("buy oat milk", ctx)).toEqual({});
  });

  it("learns from repeated corrections", () => {
    const words = learned([
      ["groceries", 3, null, 3],
      ["milk", 3, null, 2],
    ]);
    expect(classify("milk and groceries", { ...ctx, learned: words })).toEqual({
      areaId: 3,
      via: "learned",
    });
  });

  it("does not trust a single correction", () => {
    expect(classify("milk", { ...ctx, learned: learned([["milk", 3, null, 1]]) })).toEqual({});
  });

  it("stays quiet when areas compete", () => {
    const words = learned([
      ["review", 2, null, 3],
      ["review", 3, null, 3],
    ]);
    expect(classify("review", { ...ctx, learned: words })).toEqual({});
  });

  it("guesses the project too when it is clear", () => {
    const words = learned([
      ["ranking", 2, 11, 4],
      ["elastic", 2, 11, 2],
    ]);
    expect(classify("ranking tweaks for elastic", { ...ctx, learned: words })).toEqual({
      areaId: 2,
      projectId: 11,
      via: "learned",
    });
  });
});
