import { expect, test } from "@playwright/test";

// The desktop layout: side navigation and the two-pane Inbox. Phones keep the bottom tabs.
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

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
  aiEnabled: false,
  aiProvider: null,
};
const areas = [
  { id: 1, name: "Inbox", emoji: "📥" },
  { id: 2, name: "Work", emoji: "💼" },
];
const item = (id: number, title: string) => ({
  id,
  title,
  rawText: title,
  status: "next",
  firstStep: null,
  estimateMin: null,
  energy: null,
  dueAt: null,
  dueKind: null,
  skipCount: 0,
  confirmed: false,
  tags: [],
  source: "telegram",
  sourceUrl: null,
  sourceFrom: null,
  aiSuggested: false,
  createdAt: "2026-12-04T10:00:00Z",
  area: areas[0],
  project: null,
  parent: null,
});

test("desktop uses a side nav and a two-pane inbox", async ({ page }) => {
  await page.route("https://telegram.org/**", (route) => route.fulfill({ body: "" }));
  await page.route("**/api/me", (route) => route.fulfill({ json: me }));
  await page.route("**/api/today", (route) => route.fulfill({ json: { picks: [], energy: null } }));
  await page.route("**/api/inbox", (route) =>
    route.fulfill({
      json: {
        items: [item(7, "Call the dentist"), item(8, "Renew passport")],
        areas,
        projects: [],
      },
    }),
  );
  const accept = page.waitForRequest((req) => req.url().includes("/api/items/8"));
  await page.route("**/api/items/8/**", (route) => route.fulfill({ json: item(8, "x") }));
  await page.route("**/api/items/8", (route) => route.fulfill({ json: item(8, "x") }));

  await page.goto("/inbox");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: /Inbox/ })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByText("2", { exact: true })).toBeVisible();

  // The detail pane follows the keyboard selection.
  await expect(page.getByRole("heading", { level: 2, name: "Call the dentist" })).toBeVisible();
  await page.keyboard.press("j");
  await expect(page.getByRole("heading", { level: 2, name: "Renew passport" })).toBeVisible();
  await expect(page.getByText("2 of 2")).toBeVisible();
  await page.keyboard.press("Enter");
  await accept;
});
