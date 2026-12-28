import { expect, test } from "@playwright/test";

test("shows a working login page", async ({ page }) => {
  await page.goto("");
  await expect(page).toHaveTitle(/VOF/);

  const form = page.locator("form");
  await expect(form.locator('mdui-text-field[name="email"]')).toBeVisible();
  await expect(form.locator('mdui-text-field[name="password"]')).toBeVisible();
  await expect(form.locator('button[type="submit"]')).toBeVisible();

  await page.locator('a[href$="/login/create"]').first().click();

  await expect(page).toHaveURL(/\/login\/create$/);
  await expect(
    page.locator('mdui-text-field[name="new-password"]'),
  ).toBeVisible();
});

test("keeps the sign-up form filled in while reading the Terms", async ({
  page,
}) => {
  await page.goto("login/create");

  const email = page.locator('mdui-text-field[name="email"] input');
  await email.fill("someone@example.org");
  await expect(page.locator('mdui-checkbox[name="agree"]')).toBeVisible();

  await page.locator('footer a[href$="/terms.html"]').click();
  const popup = page.getByRole("dialog");
  await expect(
    popup.frameLocator("iframe").getByRole("heading", { level: 1 }),
  ).toHaveText("Terms of Use");
  await popup.getByRole("button", { name: "Close" }).click();

  await expect(popup).toHaveCount(0);
  await expect(page).toHaveURL(/\/login\/create$/);
  await expect(email).toHaveValue("someone@example.org");
});
