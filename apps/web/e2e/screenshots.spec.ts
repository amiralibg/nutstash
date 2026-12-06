import { devices, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

// README screenshots of the canvas. Run with: SCREENSHOTS=1 pnpm --filter @wisp/web e2e screenshots
test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 to regenerate docs/images");

const out = (name: string) =>
  fileURLToPath(new URL(`../../../docs/images/${name}`, import.meta.url));
const me = {
  id: 7,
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
  aiEnabled: false,
  aiProvider: null,
};

async function stage(page: Page) {
  await page.route("https://telegram.org/**", (r) => r.fulfill({ body: "" }));
  await page.route("**/api/me", (r) => r.fulfill({ json: me }));
  await page.goto("/canvas?dev");
  await page.getByRole("button", { name: "Got it" }).click();
  const write = async (x: number, y: number, text: string) => {
    await page.mouse.click(x, y);
    for (const [i, line] of text.split("\n").entries()) {
      // Enter continues task lists by itself; type the rest of the line only.
      if (i > 0) await page.keyboard.press("Enter");
      await page.keyboard.type(i > 0 ? line.replace(/^\[ \] /, "") : line);
    }
    await page.keyboard.press("Escape");
  };
  const loop = async (cx: number, cy: number, rx: number, ry: number) => {
    await page.keyboard.press("i");
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.08)
      await page.mouse.move(
        cx + Math.cos(a) * rx * (1 + 0.04 * Math.sin(a * 3)),
        cy + Math.sin(a) * ry,
      );
    await page.mouse.up();
    await page.keyboard.press("w");
  };
  await write(560, 640, "# life");
  await write(570, 715, "[ ] book dentist\n[ ] renew passport");
  const brief = page.getByRole("complementary", { name: "Brief" });
  for (let i = 0; i < 4; i++) await brief.getByRole("button", { name: "Skip ahead a day" }).click();
  await loop(860, 300, 360, 230);
  await write(660, 150, "# wisp");
  await write(
    670,
    230,
    "[ ] sketch the line model\n[ ] fading that feels kind\n[ ] export old data",
  );
  await write(980, 360, "the board should talk to me\nlike a friend in the margins");
  await write(680, 420, "[ ] send invoice to client @today");
  await write(1000, 800, "call mom @tomorrow");
  await write(1180, 690, "breathe.");
  await write(1150, 600, "remember: I work best before noon");
  await brief.getByRole("button", { name: "Skip ahead a day" }).click();
  await page.mouse.move(10, 10);
  await page.waitForTimeout(1200);
}

test.use({
  ...devices["Desktop Chrome"],
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});

test("canvas screenshots", async ({ page }) => {
  await stage(page);
  await page.screenshot({ path: out("canvas.png") });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("invoice");
  await page.screenshot({ path: out("canvas-search.png") });
});
