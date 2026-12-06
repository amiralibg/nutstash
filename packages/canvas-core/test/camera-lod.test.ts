import { describe, expect, it } from "vitest";
import { Camera } from "../src/camera.js";
import { pickLod } from "../src/lod.js";

describe("camera", () => {
  it("zoomAt keeps the world point under the cursor fixed", () => {
    const cam = new Camera();
    cam.setViewportSize({ w: 800, h: 600 });
    cam.set({ x: 37, y: -12, z: 0.8 });
    const screen = { x: 300, y: 220 };
    const before = cam.screenToWorld(screen);
    cam.zoomAt(screen, 1.7);
    const after = cam.screenToWorld(screen);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    expect(cam.get().z).toBeCloseTo(1.36, 9);
  });

  it("round-trips screen and world", () => {
    const cam = new Camera();
    cam.set({ x: 10, y: 20, z: 2 });
    const w = cam.screenToWorld({ x: 50, y: 60 });
    expect(cam.worldToScreen(w)).toEqual({ x: 50, y: 60 });
  });

  it("fit frames a box inside the insets", () => {
    const cam = new Camera();
    cam.setViewportSize({ w: 1000, h: 800 });
    cam.fit({ x: 100, y: 100, w: 400, h: 200 }, { padding: 0, insets: { left: 200 }, maxZoom: 5 });
    const tl = cam.worldToScreen({ x: 100, y: 100 });
    const br = cam.worldToScreen({ x: 500, y: 300 });
    expect(tl.x).toBeCloseTo(200);
    expect(br.x).toBeCloseTo(1000);
    expect((tl.y + br.y) / 2).toBeCloseTo(400);
  });

  it("persists through a CameraStore", async () => {
    let saved: unknown = null;
    const cam = new Camera({ load: () => ({ x: 5, y: 6, z: 2 }), save: (s) => (saved = s) });
    expect(cam.get()).toEqual({ x: 5, y: 6, z: 2 });
    cam.panBy(10, 0);
    cam.destroy();
    expect(saved).toEqual({ x: 15, y: 6, z: 2 });
  });
});

describe("pickLod", () => {
  it("switches at the thresholds with hysteresis", () => {
    expect(pickLod(1, "full")).toBe("full");
    expect(pickLod(0.48, "full")).toBe("full"); // inside the band
    expect(pickLod(0.45, "full")).toBe("simple");
    expect(pickLod(0.52, "simple")).toBe("simple");
    expect(pickLod(0.55, "simple")).toBe("full");
    expect(pickLod(0.17, "simple")).toBe("simple");
    expect(pickLod(0.15, "simple")).toBe("block");
    expect(pickLod(0.22, "block")).toBe("block");
    expect(pickLod(0.25, "block")).toBe("simple");
    expect(pickLod(0.6, "block")).toBe("full");
  });
});
