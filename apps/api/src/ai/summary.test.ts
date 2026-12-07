import { describe, expect, it } from "vitest";
import { briefSummary, localNow, MAX_BLOCKS } from "./summary.js";

const NOW = Date.UTC(2026, 11, 7, 8, 30); // Monday 09:30 in Berlin
const DAY = 86_400_000;

describe("briefSummary", () => {
  it("swaps ids for refs and sends only texts, due times, ages and loop names", () => {
    const { input, refs } = briefSummary(
      {
        blocks: [
          {
            id: "old-block",
            loop: null,
            touched: NOW - 9 * DAY,
            lines: [{ id: "l9", text: "[ ] renew passport" }],
          },
          {
            id: "item-a",
            loop: "Admin",
            touched: NOW - 2 * DAY,
            lines: [
              {
                id: "line-1",
                text: "[ ] call the bank @3pm",
                due: NOW + 5.5 * 3600_000,
                postpones: 3,
              },
              { id: "blank", text: "   " },
            ],
          },
        ],
        memory: ["  sharp before noon "],
        oneThing: null,
      },
      NOW,
      "Europe/Berlin",
    );
    expect(input.now).toBe("2026-12-07 (Monday) 09:30");
    expect(input.memory).toEqual(["sharp before noon"]);
    // Newest first; blank lines dropped.
    expect(input.blocks[0]).toEqual({
      ref: "b1",
      loop: "Admin",
      ageDays: 2,
      lines: [{ ref: "b1.1", text: "[ ] call the bank @3pm", due: "2026-12-07 15:00", moved: 3 }],
    });
    expect(input.blocks[1]!.ageDays).toBe(9);
    expect(refs.get("b1.1")).toEqual({ itemId: "item-a", lineId: "line-1" });
    expect(refs.get("b2")).toEqual({ itemId: "old-block", lineId: null });
    expect(JSON.stringify(input)).not.toContain("item-a");
  });

  it("caps how much one request sends", () => {
    const blocks = Array.from({ length: MAX_BLOCKS + 30 }, (_, i) => ({
      id: `b${i}`,
      loop: null,
      touched: NOW - i * 1000,
      lines: [{ id: "x", text: "x".repeat(1000) }],
    }));
    const { input } = briefSummary({ blocks, memory: [], oneThing: null }, NOW, "UTC");
    expect(input.blocks).toHaveLength(MAX_BLOCKS);
    expect(input.blocks[0]!.lines[0]!.text.length).toBe(300);
  });

  it("formats the local time with the weekday", () => {
    expect(localNow("UTC", Date.UTC(2026, 11, 4, 10, 0))).toBe("2026-12-04 (Friday) 10:00");
  });
});
