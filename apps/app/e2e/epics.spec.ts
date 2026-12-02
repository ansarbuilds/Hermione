import { expect, test } from "@playwright/test";

test("the Epics page lists epics that open into their stats", async ({ page }) => {
  await page.goto("/w/hermione/epics");
  await expect(page.getByRole("heading", { name: "Epics", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: /Epics/ }).first()).toHaveAttribute("aria-current", "page");
  const row = page.locator(".epic-row").first();
  const head = row.locator(".epic-head");
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
  await expect(row.getByRole("table")).toBeVisible();
  await expect(row.getByText("Open work")).toBeVisible();
  await expect(row.getByText("Recent comments")).toBeVisible();
  await page.getByRole("tab", { name: /Done/ }).click();
  await expect(page.getByText("No epic is done yet.")).toBeVisible();
  await page.getByRole("tab", { name: /All/ }).click();
  await expect(page.locator(".epic-row")).not.toHaveCount(0);
});

test("New epic starts the form as an epic", async ({ page }) => {
  await page.goto("/w/hermione/epics");
  await page.getByRole("link", { name: "New epic" }).click();
  await expect(page.locator('input[name="type"]')).toHaveValue("epic");
});
