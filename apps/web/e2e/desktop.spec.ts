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

test("desktop: side nav, one Inbox with today on top, keyboard triage", async ({ page }) => {
  const sorted = { ...item(9, "Plan the offsite"), confirmed: true, area: areas[1] };
  const pick = { ...item(5, "Send the invoice"), confirmed: true, area: areas[1] };
  const inbox = [item(7, "Call the dentist"), item(8, "Renew passport")];
  await page.route("https://telegram.org/**", (route) => route.fulfill({ body: "" }));
  await page.route("**/api/me", (route) => route.fulfill({ json: me }));
  await page.route("**/api/today", (route) =>
    route.fulfill({ json: { picks: [pick], energy: null } }),
  );
  await page.route("**/api/inbox", (route) =>
    route.fulfill({ json: { items: inbox, areas, projects: [] } }),
  );
  await page.route("**/api/items", (route) =>
    route.fulfill({ json: { items: [pick, ...inbox, sorted], areas, projects: [] } }),
  );
  await page.route("**/api/items/8/accept", (route) => route.fulfill({ json: item(8, "x") }));
  await page.route("**/api/items/8", (route) => route.fulfill({ json: item(8, "x") }));

  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link")).toHaveText(["Inbox2", "Projects", "Settings"]);

  // Every task sits under its area; today's pick is marked and first in its area.
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["📥 Inbox", "💼 Work"]);
  await expect(page.locator("#row-5")).toContainText("Today");

  const title = page.getByRole("complementary", { name: "Edit task" }).getByLabel("Task");
  await page.keyboard.press("j");
  await expect(title).toHaveValue("Call the dentist");
  await page.keyboard.press("j");
  await expect(title).toHaveValue("Renew passport");

  const filed = page.waitForRequest((r) => r.method() === "PATCH");
  await page.keyboard.press("2");
  expect((await filed).postDataJSON()).toEqual({ areaId: 2 });
  const accepted = page.waitForRequest((r) => r.url().endsWith("/api/items/8/accept"));
  await page.keyboard.press("Enter");
  await accepted;
});
