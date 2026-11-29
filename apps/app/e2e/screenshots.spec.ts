import { test } from "@playwright/test";

// `pnpm screenshots` refreshes the images in docs/screenshots for the README.
test.skip(!process.env.SCREENSHOTS, "Only when SCREENSHOTS=1");

const shots: [string, string][] = [
  ["home", "/w/hermione"],
  ["board", "/w/hermione/board"],
  ["issue", "/w/hermione/issues/HER-1"],
  ["sprints", "/w/hermione/sprints"],
  ["page", "/w/hermione/pages/getting-started"],
  ["landing", "/"],
];

for (const theme of ["light", "dark"] as const) {
  for (const [name, path] of shots) {
    test(`${name} (${theme})`, async ({ page }) => {
      await page.addInitScript((value) => {
        localStorage.setItem("hermione-appearance-v3", JSON.stringify({ theme: value, preset: "stone", accent: "theme", font: "theme", density: "comfortable" }));
      }, theme);
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `../../docs/screenshots/${name}-${theme}.jpg`, type: "jpeg", quality: 82 });
    });
  }
}
