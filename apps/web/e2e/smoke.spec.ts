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
    route.fulfill({ json: { botUsername: "wisp_bot", devLogin: true } }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as developer" })).toBeVisible();
});

test("email sign-in for the owner", async ({ page }) => {
  await blockTelegram(page);
  let signedIn = false;
  await page.route("**/api/me", (route) =>
    signedIn
      ? route.fulfill({ json: me })
      : route.fulfill({ status: 401, json: { error: "Not signed in" } }),
  );
  await page.route("**/api/config", (route) =>
    route.fulfill({ json: { botUsername: null, devLogin: false, ownerLogin: true } }),
  );
  await page.route("**/api/auth/password", (route) => {
    signedIn = true;
    return route.fulfill({ json: me });
  });
  await page.goto("/");
  await page.getByLabel("Email").fill("me@example.com");
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("application", { name: "Your canvas" })).toBeVisible();
});

test("old pages lead to the canvas; Settings has devices", async ({ page }) => {
  await signedIn(page);
  await page.route("**/api/devices", (route) => route.fulfill({ json: { devices: [] } }));
  await page.route("**/api/devices/code", (route) =>
    route.fulfill({
      json: { code: "ABCD-EFGH", expiresAt: new Date(Date.now() + 6e5).toISOString() },
    }),
  );
  await page.goto("/inbox");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("application", { name: "Your canvas" })).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Add a device" }).click();
  await expect(page.getByText("ABCD-EFGH")).toBeVisible();
});
