import { expect, test } from "@playwright/test";

// Screenshot comparisons (Q2): key screens in both themes, compared with the
// images in visual.spec.ts-snapshots/. Fonts and anti-aliasing differ between
// systems, so the images are made on a Mac and compared on a Mac:
//   pnpm visual            compare (before each release, with the Q1 check)
//   pnpm visual:update     accept the new look after a deliberate change
test.skip(!process.env.VISUAL, "Only when VISUAL=1 (pnpm visual)");
test.skip(process.platform !== "darwin", "The images are made on a Mac");

const W = "/w/hermione";
const screens: [string, string][] = [
  ["home", W],
  ["board", `${W}/board`],
  ["issues", `${W}/issues`],
  ["issue", `${W}/issues/HER-1`],
  ["page", `${W}/pages/getting-started`],
  ["reports", `${W}/reports`],
  ["settings", `${W}/settings`],
];

for (const theme of ["light", "dark"] as const) {
  for (const [name, path] of screens) {
    test(`${name} looks as it did (${theme})`, async ({ page }) => {
      // The same day every run, so "due today" and charts don't move.
      await page.clock.setFixedTime(new Date("2026-11-27T10:00:00"));
      await page.addInitScript((value) => {
        localStorage.setItem("hermione-appearance-v2", JSON.stringify({ theme: value, accent: "blue", font: "inter", density: "comfortable", text: "normal", contrast: "auto", language: "en" }));
      }, theme);
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`${name}-${theme}.png`, {
        animations: "disabled",
        caret: "hide",
        maxDiffPixelRatio: 0.01,
        // Relative times ("3 minutes ago") and toasts change between runs.
        mask: [page.locator("time"), page.locator(".toaster")],
      });
    });
  }
}
