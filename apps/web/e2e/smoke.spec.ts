import { expect, test, type Page } from "@playwright/test";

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
  aiProvider: null,
};

const task = (over: Record<string, unknown> = {}) => ({
  id: 7,
  title: "Fix the flaky test in billing",
  rawText: "Fix the flaky test in billing",
  status: "next",
  firstStep: "Open the CI log",
  estimateMin: 30,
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
  area: { id: 2, name: "Work", emoji: "💼" },
  project: null,
  parent: null,
  ...over,
});

// The Telegram scripts are irrelevant here and must not slow the tests down.
async function blockTelegram(page: Page) {
  await page.route("https://telegram.org/**", (route) => route.fulfill({ body: "" }));
}

async function signedIn(page: Page) {
  await blockTelegram(page);
  await page.route("**/api/me", (route) => route.fulfill({ json: me }));
}

test("shows the login screen without a session", async ({ page }) => {
  await blockTelegram(page);
  await page.route("**/api/me", (route) =>
    route.fulfill({ status: 401, json: { error: "Not signed in" } }),
  );
  await page.route("**/api/config", (route) =>
    route.fulfill({ json: { botUsername: "nutstash_bot", devLogin: true } }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your second brain, on Telegram" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as developer" })).toBeVisible();
});

test("Now shows one task and completes it", async ({ page }) => {
  await signedIn(page);
  let done = false;
  await page.route("**/api/now", (route) =>
    route.fulfill({
      json: done
        ? { task: null, reasons: [], plannedLeft: 0, energy: null }
        : { task: task(), reasons: ["dueSoon"], plannedLeft: 2, energy: null },
    }),
  );
  await page.route("**/api/items/7/done", (route) => {
    done = true;
    return route.fulfill({ json: { task: task({ status: "done" }), parentDone: false } });
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Fix the flaky test in billing" })).toBeVisible();
  await expect(page.getByText("Due soon")).toBeVisible();
  await expect(page.getByText("Open the CI log")).toBeVisible();
  await expect(page.getByText("2 more planned today")).toBeVisible();

  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("status")).toContainText("✅");
  await expect(page.getByText("Nothing waiting right now")).toBeVisible();
});

test("Inbox files the selected item with a number key", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/inbox", (route) =>
    route.fulfill({
      json: {
        items: [task({ area: { id: 1, name: "Inbox", emoji: "📥" } })],
        areas: [
          { id: 1, name: "Inbox", emoji: "📥" },
          { id: 2, name: "Work", emoji: "💼" },
        ],
        projects: [],
      },
    }),
  );
  const patch = page.waitForRequest(
    (req) => req.url().endsWith("/api/items/7") && req.method() === "PATCH",
  );
  await page.route("**/api/items/7", (route) => route.fulfill({ json: task({ confirmed: true }) }));

  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Sort later, not now" })).toBeVisible();
  await page.keyboard.press("2");
  expect((await patch).postDataJSON()).toEqual({ areaId: 2 });
});

test("bottom navigation reaches every screen", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/now", (route) =>
    route.fulfill({ json: { task: null, reasons: [], plannedLeft: 0, energy: null } }),
  );
  await page.route("**/api/today", (route) => route.fulfill({ json: { picks: [], energy: null } }));
  await page.route("**/api/items", (route) =>
    route.fulfill({ json: { items: [], areas: [], projects: [] } }),
  );
  await page.route("**/api/projects", (route) =>
    route.fulfill({ json: { projects: [], areas: [] } }),
  );
  await page.goto("/");
  for (const name of ["Today", "Tasks", "Projects", "Settings"]) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  }
});

test("focus rings show for the keyboard only, and fields never get one", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/projects", (route) =>
    route.fulfill({
      json: { projects: [], areas: [{ id: 2, name: "Work", emoji: "💼", keywords: [] }] },
    }),
  );
  await page.goto("/settings");
  const outline = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).outlineStyle);

  await expect(page.locator("#picks")).toHaveValue("3");
  const patch = page.waitForRequest((req) => req.method() === "PATCH");
  const more = page.getByRole("button", { name: "One more task per day" });
  await more.click();
  await more.click();
  await expect(page.locator("#picks")).toHaveValue("5");
  expect(await outline("#picks")).toBe("none");
  expect((await patch).postDataJSON()).toEqual({ dailyPicks: 5 });

  await page.locator("#morningAt").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  expect(await outline("#morningAt")).toBe("none");

  const save = page.getByRole("button", { name: "Save" });
  await save.click();
  expect(await save.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
  await page.locator("#new-area").focus();
  await page.keyboard.press("Tab");
  await expect(save).toBeFocused();
  expect(await save.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
});

test("Tasks adds a task and edits one", async ({ page }) => {
  await signedIn(page);
  const areas = [
    { id: 1, name: "Inbox", emoji: "📥" },
    { id: 2, name: "Work", emoji: "💼" },
  ];
  const item = { ...task(), confirmed: true, snoozedUntil: null, doneAt: null };
  await page.route("**/api/items", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 201, json: { ...item, id: 8, title: "Call mom" } })
      : route.fulfill({ json: { items: [item], areas, projects: [] } }),
  );
  await page.route("**/api/items/7", (route) =>
    route.fulfill({ json: { ...item, title: "Fix the flaky billing test" } }),
  );

  await page.goto("/tasks");
  await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();

  const created = page.waitForRequest(
    (r) => r.url().endsWith("/api/items") && r.method() === "POST",
  );
  await page.getByLabel("Add a task").fill("Call mom tomorrow");
  await page.getByLabel("Add a task").press("Enter");
  expect((await created).postDataJSON()).toEqual({ text: "Call mom tomorrow" });

  await page.getByRole("button", { name: /^Fix the flaky test in billing/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit task" });
  await dialog.getByLabel("Task").fill("Fix the flaky billing test");
  const patched = page.waitForRequest((r) => r.method() === "PATCH");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  expect((await patched).postDataJSON()).toEqual({ title: "Fix the flaky billing test" });
});
