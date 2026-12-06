import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Engine performance suite (canvas plan, section 6 "Budgets").
 *
 * Each metric is compared with e2e/perf-baseline.json for this environment ("ci" on CI,
 * "local" elsewhere) and fails on a regression above 15 % (plus a small absolute noise
 * floor). `PERF_UPDATE=1` writes the measured numbers as the new baseline.
 * `PERF_BUDGETS=1` also checks the absolute budgets, meant for the reference machine.
 */

const here = dirname(fileURLToPath(import.meta.url));
const baselinePath = resolve(here, "perf-baseline.json");
const env = process.env.CI ? "ci" : "local";
const STRESS = "/?stress=5000&strokes=2000&hud=0";

interface Metric {
  value: number;
  /** Absolute budget (lower is better). */
  budget: number;
  /** Absolute slack added to the 15 % allowance, for metrics near zero. */
  floor: number;
}
const results: Record<string, Metric> = {};

type Baseline = Record<string, Record<string, number>>;
const readBaseline = (): Baseline =>
  existsSync(baselinePath) ? (JSON.parse(readFileSync(baselinePath, "utf8")) as Baseline) : {};

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__canvas?.perf.ready === true, null, { timeout: 60_000 });
  // Let the mount queue drain.
  await page.waitForFunction(
    () =>
      new Promise<boolean>((res) => {
        let quiet = 0;
        const tick = () => {
          const s = window.__canvas.editor.view?.stats;
          quiet = s && s.mountsLastFrame === 0 ? quiet + 1 : 0;
          if (quiet >= 10) res(true);
          else requestAnimationFrame(tick);
        };
        tick();
      }),
    null,
    { timeout: 60_000 },
  );
}

async function metrics(cdp: CDPSession): Promise<Record<string, number>> {
  const { metrics: list } = (await cdp.send("Performance.getMetrics")) as {
    metrics: { name: string; value: number }[];
  };
  return Object.fromEntries(list.map((m) => [m.name, m.value]));
}

const p95 = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] ?? 0;
};

test.describe.configure({ mode: "serial" });

test("pan and zoom across 5,000 items + 2,000 strokes", async ({ page }) => {
  await page.goto(STRESS);
  await ready(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const before = await metrics(cdp);
  // One camera change per frame: a slow figure-eight with a zoom wave, crossing several screens.
  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((res) => {
        const ed = window.__canvas.editor;
        ed.camera.set({ x: -2000, y: -2000, z: 1 });
        const deltas: number[] = [];
        let last = performance.now();
        let i = 0;
        const N = 360;
        const step = (now: number) => {
          deltas.push(now - last);
          last = now;
          const t = (i / N) * Math.PI * 2;
          const z = 0.85 + 0.3 * Math.sin(t * 2);
          const cx = 3000 + 1600 * Math.sin(t),
            cy = 3000 + 900 * Math.sin(2 * t);
          const { w, h } = ed.camera.viewportSize;
          ed.camera.set({ x: w / 2 - cx * z, y: h / 2 - cy * z, z });
          if (++i < N) requestAnimationFrame(step);
          else res(deltas.slice(5));
        };
        requestAnimationFrame(step);
      }),
  );
  const after = await metrics(cdp);
  const n = frames.length;
  const mainMs = ((after.TaskDuration! - before.TaskDuration!) * 1000) / n;
  results.panZoomP95FrameMs = { value: p95(frames), budget: 16.7 * 1.1, floor: 1 };
  results.panZoomMainThreadMsPerFrame = { value: mainMs, budget: 8, floor: 0.5 };
  console.log(
    `pan/zoom: p95 frame ${p95(frames).toFixed(2)} ms, main thread ${mainMs.toFixed(2)} ms/frame over ${n} frames`,
  );
});

test("zooming out to the whole board and back crosses every LOD smoothly", async ({ page }) => {
  await page.goto(STRESS);
  await ready(page);
  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((res) => {
        const ed = window.__canvas.editor;
        const { w, h } = ed.camera.viewportSize;
        const c = { x: 11000, y: 11000 };
        const deltas: number[] = [];
        let last = performance.now();
        let i = 0;
        const N = 300;
        const lods = new Set<string>();
        const step = (now: number) => {
          deltas.push(now - last);
          last = now;
          // 1 → 0.06 → 1, in log space
          const t = i / N;
          const z = Math.exp(Math.log(0.06) * Math.sin(t * Math.PI));
          ed.camera.set({ x: w / 2 - c.x * z, y: h / 2 - c.y * z, z });
          lods.add(ed.view?.currentLod ?? "");
          if (++i < N) requestAnimationFrame(step);
          else res(lods.size === 3 ? deltas.slice(5) : []);
        };
        requestAnimationFrame(step);
      }),
  );
  expect(frames.length).toBeGreaterThan(0);
  results.zoomOutP95FrameMs = { value: p95(frames), budget: 16.7 * 1.1, floor: 1 };
  console.log(
    `zoom out/in: p95 frame ${p95(frames).toFixed(2)} ms, worst ${Math.max(...frames).toFixed(1)} ms`,
  );
});

test("pan and zoom inside the margin cause zero React commits", async ({ page }) => {
  await page.goto(STRESS);
  await ready(page);
  const commits = await page.evaluate(
    () =>
      new Promise<number>((res) => {
        const { editor: ed, perf } = window.__canvas;
        const start = perf.commits;
        let i = 0;
        const step = () => {
          ed.camera.panBy(Math.sin(i / 10) * 4, Math.cos(i / 10) * 3);
          ed.camera.zoomAt({ x: 640, y: 400 }, 1 + Math.sin(i / 15) * 0.004);
          if (++i < 240) requestAnimationFrame(step);
          else requestAnimationFrame(() => res(perf.commits - start));
        };
        requestAnimationFrame(step);
      }),
  );
  results.reactCommitsDuringPanZoom = { value: commits, budget: 0, floor: 0 };
  expect(commits).toBe(0);
});

test("dragging one item stays under 4 ms of scripting per frame", async ({ page }) => {
  await page.goto(STRESS);
  await ready(page);
  const start = await page.evaluate(() => {
    const ed = window.__canvas.editor;
    ed.camera.set({ x: 0, y: 0, z: 1 });
    const id = ed.store.ids().find((i) => ed.store.get(i)?.type === "box") as string;
    const it = ed.store.get(id)!;
    ed.camera.set({ x: 400 - it.x, y: 300 - it.y, z: 1 });
    return { x: 420, y: 320 };
  });
  await page.waitForTimeout(300);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const before = await metrics(cdp);
  const STEPS = 120;
  for (let i = 1; i <= STEPS; i++) {
    await page.mouse.move(start.x + i * 3, start.y + Math.sin(i / 10) * 40);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  const after = await metrics(cdp);
  await page.mouse.up();
  const scriptMs = ((after.ScriptDuration! - before.ScriptDuration!) * 1000) / STEPS;
  results.dragScriptMsPerFrame = { value: scriptMs, budget: 4, floor: 0.3 };
  console.log(`drag: ${scriptMs.toFixed(2)} ms scripting per frame`);
  const moved = await page.evaluate(() => window.__canvas.editor.selection.ids.length);
  expect(moved).toBe(1);
});

test("opening 7,000 items from IndexedDB", async ({ page }) => {
  const url = `${STRESS}&db=perf-${Date.now()}`;
  await page.goto(url);
  await ready(page);
  await page.waitForTimeout(1500); // let y-indexeddb finish writing
  const samples: number[] = [];
  for (let i = 0; i < 3; i++) {
    await page.reload();
    await page.waitForFunction(() => window.__canvas?.perf.ready === true, null, {
      timeout: 60_000,
    });
    const ms = await page.evaluate(
      () => performance.getEntriesByName("canvas:open")[0]?.duration ?? -1,
    );
    const size = await page.evaluate(() => window.__canvas.editor.store.size);
    expect(size).toBe(7000);
    samples.push(ms);
  }
  samples.sort((a, b) => a - b);
  const median = samples[1] as number;
  results.openFromIndexedDbMs = { value: median, budget: 300, floor: 20 };
  console.log(
    `open: ${samples.map((s) => s.toFixed(0)).join(", ")} ms (median ${median.toFixed(0)})`,
  );
});

test.afterAll(() => {
  const baseline = readBaseline();
  const current = Object.fromEntries(
    Object.entries(results).map(([k, m]) => [k, Number(m.value.toFixed(2))]),
  );
  mkdirSync(resolve(here, "../test-results"), { recursive: true });
  writeFileSync(
    resolve(here, "../test-results/perf-current.json"),
    JSON.stringify({ env, ...current }, null, 2),
  );
  if (process.env.PERF_UPDATE) {
    baseline[env] = current;
    writeFileSync(baselinePath, JSON.stringify(baseline, null, 2) + "\n");
    console.log(`Baseline for "${env}" updated.`);
    return;
  }
  const base = baseline[env];
  const failures: string[] = [];
  for (const [name, m] of Object.entries(results)) {
    const b = base?.[name];
    if (b === undefined) console.warn(`No "${env}" baseline for ${name}; run with PERF_UPDATE=1.`);
    else if (m.value > b * 1.15 + m.floor)
      failures.push(`${name}: ${m.value.toFixed(2)} vs baseline ${b} (+15 %)`);
    if (process.env.PERF_BUDGETS && m.value > m.budget)
      failures.push(`${name}: ${m.value.toFixed(2)} over budget ${m.budget}`);
  }
  if (failures.length) throw new Error(`Performance regression:\n${failures.join("\n")}`);
});
