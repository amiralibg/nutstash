import { devices, expect, test, type Page } from "@playwright/test";

// The Wisp canvas at /canvas, with the API mocked. Everything else is local (IndexedDB).
test.use({ ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } });

const me = {
  id: 1,
  telegramId: 42,
  firstName: "Sam",
  timezone: "UTC",
  timezoneConfirmed: true,
  language: "en",
  morningAt: "09:00",
  eveningAt: "21:30",
  quietStart: "23:00",
  quietEnd: "08:00",
  dailyPicks: 3,
  aiEnabled: true,
  aiBrief: false,
  aiProvider: null,
};

async function open(page: Page) {
  await page.route("https://telegram.org/**", (route) => route.fulfill({ body: "" }));
  await page.route("**/api/me", (route) => route.fulfill({ json: me }));
  await page.goto("/");
  await expect(page.getByRole("application", { name: "Your canvas" })).toBeVisible();
}

async function write(page: Page, x: number, y: number, text: string) {
  await page.mouse.click(x, y);
  const box = page.getByRole("textbox", { name: "Edit text" });
  await expect(box).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
}

test("write tasks, tick one, find it with ⌘K, let it go and restore it", async ({ page }) => {
  await open(page);
  // First visit shows the tips.
  await page.getByRole("button", { name: "Got it" }).click();

  await page.mouse.click(400, 300);
  await page.keyboard.type("[ ] send invoice @3pm");
  await page.keyboard.press("Enter"); // continues the list
  await page.keyboard.type("call mom");
  await page.keyboard.press("Enter");
  await page.keyboard.type("remember: I work best before noon");
  await page.keyboard.press("Escape");

  const block = page.locator(".cv-item .text").first();
  await expect(block.locator(".task")).toHaveCount(2);
  await expect(block.locator(".at")).toHaveText("@3pm");
  await expect(block).not.toContainText("remember");

  // Tick "call mom": a reward pill floats up.
  await page.getByRole("button", { name: "Mark as done" }).nth(1).click();
  await expect(page.locator(".pop")).toBeVisible();
  await expect(block.locator(".task.done")).toHaveText(/call mom/);

  // ⌘K finds the line and flies to it.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Search the canvas" }).fill("invoice");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox")).toHaveCount(0);

  // Let it go (Move tool, Delete), then restore it from search.
  await page.keyboard.press("v");
  await page.keyboard.press("Delete");
  await expect(page.locator(".cv-item .text")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("invoice");
  await expect(page.getByRole("option").getByText("Restore")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".cv-item .text")).toHaveCount(1);

  // It all survives a reload (IndexedDB writes are async; give the last one a moment).
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.locator(".cv-item .text .task")).toHaveCount(2);
});

test("a closed stroke becomes a loop; an open one stays ink", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await page.keyboard.press("i");
  const cx = 640,
    cy = 400;
  await page.mouse.move(cx + 200, cy);
  await page.mouse.down();
  for (let a = 0; a <= Math.PI * 2 + 0.15; a += 0.12)
    await page.mouse.move(cx + Math.cos(a) * 200, cy + Math.sin(a) * 130);
  await page.mouse.up();
  await page.mouse.move(100, 650);
  await page.mouse.down();
  await page.mouse.move(200, 680, { steps: 8 });
  await page.mouse.up();
  const strokes = page.locator(".cv-stroke");
  await expect(strokes).toHaveCount(2);
  const fills = await strokes.evaluateAll((gs) =>
    gs.map((g) => (g.firstChild as SVGPathElement).style.fill),
  );
  expect(fills.filter(Boolean)).toHaveLength(1);
  expect(fills.find(Boolean)).toMatch(/rgba/);
});

test("press and hold makes the one thing and dims everything else", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await write(page, 520, 250, "[ ] the big report");
  await write(page, 800, 450, "[ ] small stuff");
  await page.keyboard.press("v");
  const target = page.locator(".cv-item", { hasText: "the big report" });
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 10);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.locator(".onething")).toContainText("the big report");
  await expect(page.locator(".brief .row.one")).toContainText("the big report");
  await expect(page.locator(".cv-item", { hasText: "small stuff" })).toHaveClass(/is-dimmed/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".cv-item", { hasText: "small stuff" })).not.toHaveClass(/is-dimmed/);
});

test("the brief: due lines in Now with Done and +1h, quiet blocks with Keep", async ({ page }) => {
  await page.route("https://telegram.org/**", (route) => route.fulfill({ body: "" }));
  await page.route("**/api/me", (route) => route.fulfill({ json: me }));
  await page.goto("/?dev");
  await page.getByRole("button", { name: "Got it" }).click();
  const brief = page.getByRole("complementary", { name: "Brief" });
  await expect(brief.getByText("Nothing's on fire.")).toBeVisible();

  await write(page, 600, 250, "[ ] pay rent @today");
  await write(page, 600, 450, "[ ] renew passport");
  // Two days and a bit later: rent is overdue, the passport is going quiet.
  for (let i = 0; i < 4; i++) await brief.getByRole("button", { name: "Skip ahead a day" }).click();
  await expect(brief.getByRole("heading", { name: /Going quiet/ })).toBeVisible();
  await expect(brief.locator(".row").filter({ hasText: "renew passport" })).toBeVisible();
  // the note in the margin says the same
  await expect(
    page.locator(".whisper").filter({ hasText: "quiet. Still yours?" }).first(),
  ).toBeVisible();

  await brief
    .locator(".row")
    .filter({ hasText: "renew passport" })
    .getByRole("button", { name: "Keep" })
    .click();
  await expect(brief.locator(".row").filter({ hasText: "renew passport" })).toHaveCount(0);

  // "@today" was 4 days ago: older than the Now window, so it doesn't nag. Write a fresh one.
  await brief.getByRole("button", { name: "Real time" }).click();
  await write(page, 600, 600, "[ ] call the bank @today");
  await brief.getByRole("button", { name: "Skip ahead a day" }).click();
  const row = brief.locator(".row.now").filter({ hasText: "call the bank" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "+1h" }).click();
  await expect(row).toHaveCount(0);

  // Memory: remember: lines arrive in the brief.
  await write(page, 900, 650, "remember: I work best before noon");
  await brief.getByRole("button", { name: /Memory/ }).click();
  await expect(brief.getByText("I work best before noon")).toBeVisible();
  // The memory line depends on the hour: before 5am it says to sleep instead.
  await expect(brief.getByText(/sharp hours|It's late/)).toBeVisible();

  // B folds the brief into a pill.
  await page.keyboard.press("b");
  await expect(page.locator(".brief.mini")).toBeVisible();
});

test("AI: fuzzy dates, brief lines and notes, start here", async ({ page }) => {
  const briefs: { blocks: { id: string }[] }[] = [];
  await page.route("https://telegram.org/**", (route) => route.fulfill({ body: "" }));
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, aiBrief: true, aiProvider: "fake · smart / fast" } }),
  );
  await page.route("**/api/ai/date", (route) =>
    route.fulfill({ json: { at: Date.now() + 5 * 86_400_000 } }),
  );
  await page.route("**/api/ai/start-here", (route) =>
    route.fulfill({ json: { step: "Open the bank's app" } }),
  );
  await page.route("**/api/ai/brief", (route) => {
    const body = route.request().postDataJSON() as { blocks: { id: string }[] };
    briefs.push(body);
    const first = body.blocks[0];
    route.fulfill({
      json: {
        brief: {
          says: ["Mornings suit the bank."],
          notes: first
            ? [{ itemId: first.id, lineId: null, text: "These two belong together." }]
            : [],
          patterns: ["Calls keep moving."],
          at: Date.now(),
        },
      },
    });
  });
  await page.goto("/?dev");
  await expect(page.getByRole("application", { name: "Your canvas" })).toBeVisible();
  await page.getByRole("button", { name: "Got it" }).click();

  // A token chrono-node can't read gets its time from AI; the words stay as typed.
  await write(page, 400, 300, "[ ] call the bank @today\ndentist @after-the-holidays");
  const block = page.locator(".cv-item .text").first();
  await expect(block).toContainText("@after-the-holidays");
  await expect(block.locator(".at.unknown")).toHaveCount(0);

  // The brief shows AI lines and patterns next to the rule-based ones.
  await expect(page.locator(".brief .say.ai").first()).toHaveText("Mornings suit the bank.");
  await expect(page.locator(".brief")).toContainText("Calls keep moving.");

  // Start here writes a step under the task that is due now (a day later, it's overdue).
  await page.getByRole("button", { name: "Skip ahead a day" }).click();
  await page.locator(".brief .row.now").getByRole("button", { name: "Start here" }).click();
  await expect(block.locator(".step")).toHaveText(/Open the bank's app/);

  // After a reload the brief sees the block and notes it.
  await page.reload();
  await expect(page.locator(".whisper.ai")).toContainText("These two belong together.");
  expect(briefs.at(-1)!.blocks.length).toBeGreaterThan(0);
});

test("a share lands in the Inbox through /api/capture", async ({ page }) => {
  const sent: unknown[] = [];
  await page.route("https://telegram.org/**", (route) => route.fulfill({ body: "" }));
  await page.route("**/api/me", (route) => route.fulfill({ json: me }));
  await page.route("**/api/capture", (route) => {
    sent.push(route.request().postDataJSON());
    route.fulfill({
      json: { itemId: "shared-1", task: false, merged: false, remembered: [], onlyMemory: false },
    });
  });
  // What the service worker stashes for a shared link with a note.
  await page.goto("/");
  await page.evaluate(async () => {
    const cache = await caches.open("wisp-share");
    await cache.put(
      "/share-inbox/s1",
      Response.json({ title: "A page", text: "read later", url: "https://a.io/x", files: [] }),
    );
  });
  await page.goto("/?share=s1");
  await expect(page.locator(".pop")).toHaveText("Saved to Inbox");
  expect(sent).toEqual([{ kind: "text", text: "read later\nhttps://a.io/x", source: "share" }]);
  await expect(page).toHaveURL(/\/$/);
  expect(
    await page.evaluate(() =>
      caches
        .has("wisp-share")
        .then(async () => (await caches.open("wisp-share")).keys())
        .then((k) => k.length),
    ),
  ).toBe(0);
});

test("glass panels blur what's behind them and cast no shadow", async ({ page }) => {
  await open(page);
  // The minifier once dropped the unprefixed backdrop-filter, leaving Chrome with see-through panels.
  for (const panel of [page.locator(".tips"), page.locator(".toolbar"), page.locator(".brief")]) {
    const style = await panel.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { filter: cs.backdropFilter, shadow: cs.boxShadow, bg: cs.backgroundColor };
    });
    expect(style.filter).toContain("blur(34px)");
    expect(style.filter).toContain("saturate(1.8)");
    // Only the inset top highlight: every shadow layer is inset.
    for (const layer of style.shadow.split(/,(?![^(]*\))/)) expect(layer).toContain("inset");
    // Opaque enough to read over a busy canvas.
    const alpha = Number(/rgba?\([^)]*,\s*([\d.]+)\)/.exec(style.bg)?.[1] ?? 1);
    expect(alpha).toBeGreaterThanOrEqual(0.7);
  }
});

async function drawLoop(page: Page, cx: number, cy: number, rx: number, ry: number) {
  await page.keyboard.press("i");
  await page.mouse.move(cx + rx, cy);
  await page.mouse.down();
  for (let a = 0; a <= Math.PI * 2 + 0.15; a += 0.1)
    await page.mouse.move(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
  await page.mouse.up();
  await page.keyboard.press("w"); // inside a loop a click with Move selects the loop
}

type Rect = { x: number; y: number; width: number; height: number };
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (i: Rect, o: Rect) =>
  i.x >= o.x && i.y >= o.y && i.x + i.width <= o.x + o.width && i.y + i.height <= o.y + o.height;

test("Tidy this loop lays out what's inside without overlaps and grows the loop", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await drawLoop(page, 640, 400, 300, 190);
  await write(page, 470, 290, "# Errands");
  await write(page, 470, 380, "[ ] call the bank about the card");
  await write(page, 470, 470, "[ ] pick up the parcel from the post office");
  await page.keyboard.press("v");
  // Pile the last block onto the one above it (⌘ skips snapping).
  const blocks = page.locator(".cv-item:has(.text)");
  await expect(blocks).toHaveCount(3);
  const from = (await blocks.nth(2).boundingBox())!,
    onto = (await blocks.nth(1).boundingBox())!;
  await page.keyboard.down("Meta");
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(onto.x + 60, onto.y + onto.height / 2 + 8, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Meta");
  const before = await Promise.all([1, 2].map((i) => blocks.nth(i).boundingBox()));
  expect(overlaps(before[0]!, before[1]!)).toBe(true);

  await page.mouse.click(60, 700); // nothing selected: tidy the loop at the centre
  await page.keyboard.press("a");
  await page.getByRole("menuitem", { name: /Tidy this loop/ }).click();
  await expect(page.locator(".pop")).toContainText("Tidied");

  const boxes = () => Promise.all([0, 1, 2].map((i) => blocks.nth(i).boundingBox()));
  await expect
    .poll(async () => {
      const [, b, c] = await boxes();
      return overlaps(b!, c!);
    })
    .toBe(false);
  const after = await boxes();
  for (const a of after) for (const b of after) if (a !== b) expect(overlaps(a!, b!)).toBe(false);
  const heading = after[0]!;
  for (const b of after.slice(1)) expect(b!.y).toBeGreaterThan(heading.y + heading.height - 1);
  const loop = (await page.locator(".cv-stroke").first().boundingBox())!;
  for (const b of after) expect(inside(b!, loop)).toBe(true);

  // One undo puts everything back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => {
      const [, b, c] = await boxes();
      return overlaps(b!, c!);
    })
    .toBe(true);
});

test("a loop grows when the text inside it runs past its edge", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await drawLoop(page, 640, 400, 170, 100);
  const loop = page.locator(".cv-stroke").first();
  const small = (await loop.boundingBox())!;
  await write(
    page,
    520,
    350,
    "[ ] need to test and fix landing page templates before the launch, then tell Wesend",
  );
  const text = page.locator(".cv-item:has(.text)").first();
  await expect
    .poll(async () => inside((await text.boundingBox())!, (await loop.boundingBox())!))
    .toBe(true);
  expect((await loop.boundingBox())!.width).toBeGreaterThan(small.width);
});

test("awareness: Wesend grows, Landing page slides down, Work stretches; one undo", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  const rect = async (x0: number, y0: number, x1: number, y1: number) => {
    await page.keyboard.press("r");
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x1, y1, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press("w");
  };
  await rect(440, 130, 1200, 570); // Work
  await rect(480, 220, 940, 360); // Wesend
  await rect(480, 390, 940, 530); // Landing page
  await write(page, 490, 165, "# Work");
  await write(page, 510, 250, "# Wesend");
  await write(page, 510, 420, "# Landing page");
  const strokes = page.locator(".cv-stroke");
  await expect(strokes).toHaveCount(3);
  const [work, wesend, landing] = [0, 1, 2].map((i) => strokes.nth(i));
  const before = {
    work: (await work!.boundingBox())!,
    landing: (await landing!.boundingBox())!,
  };

  // A pause, as a person would make: the next edit is its own undo step.
  await page.waitForTimeout(700);
  // Tasks go into Wesend until its block runs past the bottom of the loop.
  await page.locator(".cv-item .text", { hasText: "Wesend" }).click();
  await expect(page.getByRole("textbox", { name: "Edit text" })).toBeFocused();
  for (let i = 1; i <= 6; i++) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(`[ ] wesend task ${i}`);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Edit text" })).toHaveCount(0);

  const block = page.locator(".cv-item:has(.text)", { hasText: "Wesend" });
  await expect
    .poll(async () => (await landing!.boundingBox())!.y)
    .toBeGreaterThan(before.landing.y + 40);
  await page.waitForTimeout(400); // let the glide finish
  const w = (await wesend!.boundingBox())!,
    l = (await landing!.boundingBox())!,
    k = (await work!.boundingBox())!;
  expect(inside((await block.boundingBox())!, w)).toBe(true);
  expect(overlaps(w, l)).toBe(false);
  expect(inside(l, k)).toBe(true);
  expect(k.y + k.height).toBeGreaterThan(before.work.y + before.work.height);
  // The Landing page heading slid down with its loop.
  const heading = page.locator(".cv-item:has(.text)", { hasText: "Landing page" });
  expect(inside((await heading.boundingBox())!, l)).toBe(true);

  // One undo takes back the tasks and every push.
  await page.keyboard.press("v");
  await page.mouse.click(1240, 760); // focus the canvas
  await page.keyboard.press("ControlOrMeta+z");
  await expect(block.locator(".task")).toHaveCount(0);
  await expect
    .poll(async () => Math.round((await landing!.boundingBox())!.y))
    .toBe(Math.round(before.landing.y));
  expect(Math.round((await work!.boundingBox())!.height)).toBe(Math.round(before.work.height));
});

test("awareness: while dragging, the block underneath shows where it will go", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await write(page, 500, 300, "[ ] drag me onto the other one");
  await write(page, 500, 480, "[ ] I make room");
  await page.keyboard.press("v");
  const blocks = page.locator(".cv-item:has(.text)");
  const target = blocks.filter({ hasText: "I make room" });
  const start = (await target.boundingBox())!;
  const from = (await blocks.filter({ hasText: "drag me" }).boundingBox())!;
  await page.mouse.move(from.x + 30, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, start.y + 10, { steps: 10 });
  // A dashed ghost below, the real block still in place.
  const ghost = page.locator(".cv-ghost");
  await expect(ghost).toHaveCount(1);
  const g = (await ghost.boundingBox())!;
  expect(g.y).toBeGreaterThan(start.y + 10);
  expect(Math.round((await target.boundingBox())!.y)).toBe(Math.round(start.y));
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  // Dropped: it goes where the ghost was.
  await expect.poll(async () => Math.round((await target.boundingBox())!.y)).toBe(Math.round(g.y));
});

test("awareness: a pinned block stays put; a stacked loop keeps a list", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  // Pin: the block underneath doesn't move when another is dropped onto it.
  await write(page, 1000, 330, "[ ] I am pinned");
  await write(page, 1000, 230, "[ ] dropped on it");
  await page.keyboard.press("v");
  const blocks = page.locator(".cv-item:has(.text)");
  const pinned = blocks.filter({ hasText: "I am pinned" });
  await pinned.click();
  await page.keyboard.press("p");
  await expect(page.locator(".pop")).toContainText("Pinned");
  await expect(pinned).toHaveClass(/is-pinned/);
  const at = (await pinned.boundingBox())!;
  const from = (await blocks.filter({ hasText: "dropped on it" }).boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 8 });
  await expect(page.locator(".cv-ghost")).toHaveCount(0);
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(Math.round((await pinned.boundingBox())!.y)).toBe(Math.round(at.y));

  // Stack: a loop's blocks line up as a list, and stay one as they grow.
  await page.mouse.click(1200, 760);
  await page.keyboard.press("r");
  await page.mouse.move(480, 220);
  await page.mouse.down();
  await page.mouse.move(940, 620, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("w");
  await write(page, 520, 260, "# Errands");
  await write(page, 660, 400, "[ ] post office");
  await write(page, 560, 520, "[ ] pharmacy");
  await page.keyboard.press("v");
  await page.mouse.click(1200, 760); // nothing selected: the loop at the centre
  await page.keyboard.press("a");
  await page.getByRole("menuitem", { name: /Stack this loop/ }).click();
  await expect(page.locator(".pop", { hasText: "Stacked" })).toBeVisible();
  const list = ["Errands", "post office", "pharmacy"].map((t) => blocks.filter({ hasText: t }));
  await expect
    .poll(async () => {
      const xs = await Promise.all(list.map(async (b) => Math.round((await b.boundingBox())!.x)));
      return new Set(xs).size;
    })
    .toBe(1);
  const boxes = await Promise.all(list.map(async (b) => (await b.boundingBox())!));
  expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y);
  expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height);
  expect(boxes[2]!.y).toBeGreaterThanOrEqual(boxes[1]!.y + boxes[1]!.height);
});

test("resize a loop by its edges and corners; the pen keeps its width", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await drawLoop(page, 640, 400, 200, 120);
  await page.keyboard.press("v");
  const loop = page.locator(".cv-stroke").first();
  const start = (await loop.boundingBox())!;
  await page.mouse.click(start.x + 2, start.y + start.height / 2); // on the stroke
  const handle = (h: string) => page.locator(`.cv-handle[data-handle="${h}"]`);
  await expect(handle("e")).toBeVisible();
  // Pen thickness in screen pixels: scan down through the outline at the top centre.
  const penWidth = () =>
    loop.evaluate((g) => {
      const path = g.querySelector("path")!;
      const r = path.getBoundingClientRect();
      const inv = path.getScreenCTM()!.inverse();
      let n = 0;
      for (let y = r.top - 2; y < r.top + 30; y += 0.25) {
        const p = new DOMPoint(r.left + r.width / 2, y).matrixTransform(inv);
        if (path.isPointInFill(p) && !path.isPointInFill(new DOMPoint(p.x, p.y + 0.01))) break;
        if (path.isPointInFill(p)) n++;
      }
      return n / 4;
    });
  const pen = await penWidth();
  expect(pen).toBeGreaterThan(1);

  // Right edge: wider, same height.
  const e = (await handle("e").boundingBox())!;
  await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2);
  await page.mouse.down();
  await page.mouse.move(e.x + 150, e.y + 40, { steps: 6 });
  await page.mouse.up();
  const wide = (await loop.boundingBox())!;
  expect(wide.width).toBeGreaterThan(start.width + 120);
  expect(Math.abs(wide.height - start.height)).toBeLessThan(3);
  expect(Math.abs(wide.x - start.x)).toBeLessThan(3);
  expect(Math.abs((await penWidth()) - pen)).toBeLessThan(0.6);

  // Bottom-right corner with Shift keeps the new ratio.
  const se = (await handle("se").boundingBox())!;
  await page.keyboard.down("Shift");
  await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
  await page.mouse.down();
  await page.mouse.move(se.x + 60, se.y + 200, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  const big = (await loop.boundingBox())!;
  expect(big.width / big.height).toBeCloseTo(wide.width / wide.height, 1);

  // Each drag is one undo step.
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => Math.round((await loop.boundingBox())!.height))
    .toBe(Math.round(wide.height));
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => Math.round((await loop.boundingBox())!.width))
    .toBe(Math.round(start.width));
});

test("rectangle, ellipse and arrow: drawn by hand, boxes are loops, arrows follow", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  const drag = async (from: [number, number], to: [number, number], shift = false) => {
    if (shift) await page.keyboard.down("Shift");
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(to[0], to[1], { steps: 8 });
    await page.mouse.up();
    if (shift) await page.keyboard.up("Shift");
  };
  const strokes = page.locator(".cv-stroke");

  // R: a rectangle is a loop (tinted); a heading inside names it.
  await page.keyboard.press("r");
  await expect(page.getByRole("button", { name: "Rectangle" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await drag([420, 200], [680, 420]);
  await expect(strokes).toHaveCount(1);
  const fill = (i: number) =>
    strokes.nth(i).evaluate((g) => (g.firstChild as SVGPathElement).style.fill);
  expect(await fill(0)).toMatch(/rgba/);

  // O with Shift: a circle, also a loop.
  await page.keyboard.press("o");
  await drag([800, 200], [1000, 300], true);
  await expect(strokes).toHaveCount(2);
  const circle = (await strokes.nth(1).boundingBox())!;
  expect(Math.abs(circle.width - circle.height)).toBeLessThan(8);
  expect(await fill(1)).toMatch(/rgba/);

  // Text for the arrow to point at, then L: an arrow is never a loop.
  await page.keyboard.press("w");
  await page.mouse.click(700, 600);
  await page.keyboard.type("ship it");
  await page.keyboard.press("Escape");
  const target = page.locator(".cv-item:has(.text)").first();
  const tb = (await target.boundingBox())!;
  await page.keyboard.press("l");
  await drag([420, 650], [tb.x + 10, tb.y + tb.height / 2]);
  await expect(strokes).toHaveCount(3);
  expect(await fill(2)).toBe("");

  // Drag the text away: the arrow's end follows it.
  const arrowBefore = (await strokes.nth(2).boundingBox())!;
  await page.keyboard.press("v");
  await page.mouse.move(tb.x + 20, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + 220, tb.y + tb.height / 2 - 150, { steps: 8 });
  await page.mouse.up();
  const arrowAfter = (await strokes.nth(2).boundingBox())!;
  expect(arrowAfter.x + arrowAfter.width).toBeGreaterThan(arrowBefore.x + arrowBefore.width + 150);
  expect(arrowAfter.y).toBeLessThan(arrowBefore.y - 100);

  // The shapes are in the Add menu too.
  await page.keyboard.press("a");
  await page.getByRole("menuitem", { name: /Ellipse/ }).click();
  await expect(page.getByRole("button", { name: "Ellipse" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("reshape a loop by dragging points along its outline", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await drawLoop(page, 640, 400, 200, 120);
  await page.keyboard.press("v");
  const loop = page.locator(".cv-stroke").first();
  const start = (await loop.boundingBox())!;
  await page.mouse.dblclick(start.x + 2, start.y + start.height / 2);
  const points = page.locator(".cv-point");
  await expect(points.first()).toBeVisible();
  const n = await points.count();
  expect(n).toBeGreaterThanOrEqual(5);
  expect(n).toBeLessThanOrEqual(24);
  await expect(page.locator('.cv-handle[data-handle="se"]')).toBeHidden();

  // Pull the lowest point down: the outline bends there, the top stays.
  const boxes = await Promise.all(Array.from({ length: n }, (_, i) => points.nth(i).boundingBox()));
  const low = boxes.reduce((best, b, i) => (b!.y > boxes[best]!.y ? i : best), 0);
  const p = boxes[low]!;
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width / 2, p.y + 140, { steps: 8 });
  await page.mouse.up();
  const bent = (await loop.boundingBox())!;
  expect(bent.height).toBeGreaterThan(start.height + 100);
  expect(Math.abs(bent.y - start.y)).toBeLessThan(3);
  expect(Math.abs(bent.width - start.width)).toBeLessThan(20);

  // One undo per drag; Escape leaves.
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(async () => Math.round((await loop.boundingBox())!.height))
    .toBe(Math.round(start.height));
  await page.keyboard.press("Escape");
  await expect(points).toHaveCount(0);
});

test("a task's popover: add a date, change it, move the task to a section", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  // A section: a rectangle with a heading inside.
  await page.keyboard.press("r");
  await page.mouse.move(700, 160);
  await page.mouse.down();
  await page.mouse.move(1100, 420, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("w");
  await page.mouse.click(740, 200);
  await page.keyboard.type("# Launch");
  await page.keyboard.press("Escape");
  // A task outside it.
  await page.mouse.click(420, 560);
  await page.keyboard.type("[ ] fix the landing page");
  await page.keyboard.press("Escape");
  const task = page.locator(".cv-item .task", { hasText: "fix the landing page" });
  await expect(task).toHaveCount(1);

  // Add a date from the task's calendar button.
  await task.hover();
  await task.getByRole("button", { name: "Add a date" }).click();
  const menu = page.getByRole("dialog", { name: "Task" });
  await menu.getByRole("button", { name: "Tomorrow" }).click();
  await expect(task.locator(".at")).toHaveText("@tomorrow");

  // The chip opens it again: change the date, then move the task into Launch.
  await task.locator(".at").click();
  await menu.getByRole("button", { name: "Today" }).click();
  await expect(task.locator(".at")).toHaveText("@today");
  await task.locator(".at").click();
  await menu.getByRole("button", { name: "Launch" }).click();
  await expect(menu).toHaveCount(0);
  // It now sits inside the rectangle, under its heading, with its date.
  const moved = page.locator(".cv-item .task", { hasText: "fix the landing page" });
  const rect = (await page.locator(".cv-stroke").first().boundingBox())!;
  await expect
    .poll(async () => {
      const box = (await moved.boundingBox())!;
      return (
        box.x > rect.x &&
        box.y > rect.y + 40 &&
        box.x + box.width < rect.x + rect.width &&
        box.y + box.height < rect.y + rect.height
      );
    })
    .toBe(true);
  await expect(moved.locator(".at")).toHaveText("@today");
  // One undo puts it back where it was.
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(
      async () =>
        (await page.locator(".cv-item .task", { hasText: "fix the landing page" }).boundingBox())
          ?.y ?? 0,
    )
    .toBeGreaterThan(rect.y + rect.height);
});

test("archive a task from its popover, find it in the Archive, restore it", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await page.mouse.click(420, 420);
  await page.keyboard.type("[ ] renew the domain");
  await page.keyboard.press("Enter");
  await page.keyboard.type("water the plants");
  await page.keyboard.press("Escape");
  const task = page.locator(".cv-item .task", { hasText: "renew the domain" });
  await task.hover();
  await task.getByRole("button", { name: "Add a date" }).click();
  await page.getByRole("dialog", { name: "Task" }).getByRole("button", { name: "Archive" }).click();
  await expect(task).toHaveCount(0);
  await expect(page.locator(".cv-item .task", { hasText: "water the plants" })).toHaveCount(1);

  await page.getByRole("navigation", { name: "Tools" }).getByTitle("Archive").click();
  const archive = page.getByRole("complementary", { name: "Archive" });
  await expect(archive.getByRole("tab", { name: /Archived/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(archive).toContainText("renew the domain");
  // It isn't in Let go: that's for things on their way out.
  await archive.getByRole("tab", { name: /Let go/ }).click();
  await expect(archive).not.toContainText("renew the domain");
  await archive.getByRole("tab", { name: /Archived/ }).click();
  await archive.getByRole("button", { name: "Restore" }).click();
  await expect(page.locator(".cv-item .task", { hasText: "renew the domain" })).toHaveCount(1);
  await expect(archive).toContainText("Nothing archived yet");
  await page.keyboard.press("Escape");
  await expect(archive).toHaveCount(0);
});

test("daily hub: list view, repeating tasks, task-level one thing, archive done, durable headings", async ({
  page,
}) => {
  await page.route("https://telegram.org/**", (route) => route.fulfill({ body: "" }));
  await page.route("**/api/me", (route) => route.fulfill({ json: me }));
  await page.goto("/?dev");
  await expect(page.getByRole("application", { name: "Your canvas" })).toBeVisible();
  await page.getByRole("button", { name: "Got it" }).click();

  // Create an Inbox section and a heading + reference note.
  await page.keyboard.press("r");
  await page.mouse.move(620, 140);
  await page.mouse.down();
  await page.mouse.move(1020, 420, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("w");
  await write(page, 660, 180, "# Inbox");
  await write(page, 660, 260, "[ ] take vitamins @daily\nsend contract");

  // Top-right section bar shows Inbox with 2 open tasks.
  const secBar = page.getByRole("navigation", { name: "Sections" });
  await expect(secBar.getByRole("button", { name: /Inbox/ })).toContainText("2");

  // Switch to List view and add a new task directly into Inbox.
  await page.getByRole("button", { name: "List" }).click();
  const list = page.getByRole("region", { name: "Hub" });
  await expect(list).toBeVisible();
  await list.getByPlaceholder(/Add a task/).fill("buy coffee");
  await list.getByRole("button", { name: "Add" }).click();
  await expect(list).toContainText("buy coffee");

  // Tick the repeating task: it rolls forward (stays open) and counts in "1 done today".
  const vitamins = list.locator(".lv-row", { hasText: "take vitamins" });
  await vitamins.getByRole("button", { name: "Done" }).click();
  await expect(list).toContainText("1 done today");
  await expect(vitamins).not.toHaveClass(/done/);

  // Set a single task as today's one thing from the task popover.
  await list.locator(".lv-row", { hasText: "send contract" }).locator(".lv-main").click();
  await page
    .getByRole("dialog", { name: "Task" })
    .getByRole("button", { name: "Make one thing" })
    .click();
  await expect(list.locator(".lv-one")).toContainText("send contract");

  // Tick "buy coffee", then archive completed tasks cleanly.
  await list
    .locator(".lv-row", { hasText: "buy coffee" })
    .getByRole("button", { name: "Done" })
    .click();
  await list.getByRole("button", { name: "Archive done" }).click();
  await expect(list.locator(".lv-row", { hasText: "buy coffee" })).toHaveCount(0);

  // Switch back to Canvas: the heading "# Inbox" does not fade even 5 days later.
  await page.getByRole("button", { name: "Canvas" }).click();
  const brief = page.getByRole("complementary", { name: "Brief" });
  for (let i = 0; i < 5; i++) await brief.getByRole("button", { name: "Skip ahead a day" }).click();
  const headingOpacity = await page
    .locator(".cv-item", { hasText: "Inbox" })
    .first()
    .evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(headingOpacity).toBe(1);
});
