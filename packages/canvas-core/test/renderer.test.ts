import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { makeEditor, pointer } from "./helpers.js";
import type { Editor } from "../src/editor.js";

let ed: Editor | null = null;
afterEach(() => {
  ed?.destroy();
  ed = null;
  document.body.replaceChildren();
});

function mounted(e: Editor): number {
  return e.view!.root.querySelectorAll(".cv-item").length;
}

describe("renderer", () => {
  it("mounts only items near the viewport", () => {
    const el = document.createElement("div");
    document.body.append(el);
    ed = makeEditor();
    const inputs = [];
    for (let i = 0; i < 400; i++)
      inputs.push({
        type: "note",
        x: (i % 20) * 300,
        y: Math.floor(i / 20) * 300,
        data: { text: `n${i}` },
      });
    ed.createItems(inputs);
    ed.mount(el);
    ed.camera.setViewportSize({ w: 800, h: 600 });
    ed.camera.set({ x: 0, y: 0, z: 1 });
    for (let i = 0; i < 20; i++) ed.view!.flushNow();
    const n = mounted(ed);
    // viewport 800×600 + 50 % margin each side → about 1600×1200 → ~6×5 cells (+ partial)
    expect(n).toBeGreaterThan(15);
    expect(n).toBeLessThan(60);
    expect(el.getAttribute("role")).toBe("application");
    expect(el.getAttribute("aria-roledescription")).toBe("canvas");
    const item = el.querySelector<HTMLElement>(".cv-item")!;
    expect(item.getAttribute("aria-label")).toMatch(/^n\d+$/);
    expect(item.tabIndex).toBe(0);
  });

  it("moves the world with one transform and no item writes on pan", () => {
    const el = document.createElement("div");
    document.body.append(el);
    ed = makeEditor();
    ed.createItems([{ type: "note", x: 0, y: 0, data: { text: "a" } }]);
    ed.mount(el);
    ed.camera.setViewportSize({ w: 800, h: 600 });
    ed.view!.flushNow();
    const item = el.querySelector<HTMLElement>(".cv-item")!;
    const before = item.style.transform;
    ed.camera.panBy(30, 10);
    ed.view!.flushNow();
    expect(item.style.transform).toBe(before);
    expect((el.querySelector(".cv-world") as HTMLElement).style.transform).toContain(
      "translate3d(30px, 10px, 0",
    );
  });

  it("drops item DOM at block LOD and brings it back", () => {
    const el = document.createElement("div");
    document.body.append(el);
    ed = makeEditor();
    ed.createItems([{ type: "note", x: 0, y: 0, data: { text: "a" } }]);
    ed.mount(el);
    ed.camera.setViewportSize({ w: 800, h: 600 });
    ed.view!.flushNow();
    expect(mounted(ed)).toBe(1);
    ed.camera.set({ z: 0.1 });
    ed.view!.flushNow();
    expect(mounted(ed)).toBe(0);
    expect(el.dataset.lod).toBe("block");
    ed.camera.set({ z: 1 });
    ed.view!.flushNow();
    ed.view!.flushNow();
    expect(mounted(ed)).toBe(1);
    expect(el.dataset.lod).toBe("full");
  });

  it("applies decorate and re-applies it on demand", () => {
    const el = document.createElement("div");
    document.body.append(el);
    let fade = 0.5;
    ed = makeEditor({ decorate: () => ({ opacity: fade, className: "faded" }) });
    const [a] = ed.createItems([{ type: "note", data: { text: "a" } }]);
    ed.mount(el);
    ed.camera.setViewportSize({ w: 800, h: 600 });
    ed.view!.flushNow();
    const item = ed.view!.elementFor(a!)!;
    expect(item.style.opacity).toBe("0.5");
    expect(item.classList.contains("faded")).toBe(true);
    fade = 1;
    ed.redecorate();
    ed.view!.flushNow();
    expect(item.style.opacity).toBe("1");
  });

  it("keeps DOM order equal to z order", () => {
    const el = document.createElement("div");
    document.body.append(el);
    ed = makeEditor();
    const [a, b, c] = ed.createItems([
      { type: "note", data: { text: "a" } },
      { type: "note", data: { text: "b" } },
      { type: "note", data: { text: "c" } },
    ]);
    ed.mount(el);
    ed.camera.setViewportSize({ w: 800, h: 600 });
    ed.view!.flushNow();
    const order = () => [...el.querySelectorAll<HTMLElement>(".cv-item")].map((n) => n.dataset.id);
    expect(order()).toEqual([a, b, c]);
    ed.commands.sendToBack([c!]);
    ed.view!.flushNow();
    expect(order()).toEqual([c, a, b]);
  });

  it("reports unknown types once through the editor", () => {
    const ed2 = makeEditor();
    const fn = vi.fn();
    ed2.on("unknownType", fn);
    ed2.store.transact(() => {
      const y = new Y.Map<unknown>();
      ed2.store.items.set("x", y as never);
      y.set("type", "later");
    });
    ed2.store.transact(() => ed2.store.items.get("x")!.set("x", 5));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith("later");
    ed2.destroy();
  });

  it("draws alignment guides during a snapped drag and focuses navigated items", () => {
    const el = document.createElement("div");
    document.body.append(el);
    ed = makeEditor();
    const [a, b] = ed.createItems([
      { type: "note", x: 0, y: 0, data: { text: "a" } },
      { type: "note", x: 0, y: 200, data: { text: "b" } },
    ]);
    ed.mount(el);
    ed.camera.setViewportSize({ w: 800, h: 600 });
    ed.view!.flushNow();
    ed.tools.dispatch("pointerDown", pointer(ed, 10, 210));
    ed.tools.dispatch("pointerMove", pointer(ed, 13, 240, { itemId: b! }));
    ed.view!.flushNow();
    expect(el.querySelectorAll(".cv-guide").length).toBeGreaterThan(0);
    ed.tools.dispatch("pointerUp", pointer(ed, 13, 240, { itemId: b! }));
    ed.view!.flushNow();
    expect(el.querySelectorAll(".cv-guide").length).toBe(0);

    ed.selection.set([b!]);
    ed.commands.selectInDirection("up");
    ed.view!.flushNow();
    expect(document.activeElement?.getAttribute("data-id")).toBe(a);
  });
});
