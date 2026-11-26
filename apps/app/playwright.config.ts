import { defineConfig } from "@playwright/test";

// Runs the desktop app's pages in a browser, on the Vite dev server, with the
// data in IndexedDB. Every test gets a fresh browser context seeded by
// e2e/seed.ts, so tests never share data. Locally it drives installed Chrome;
// CI sets E2E_BROWSER=chromium after `playwright install chromium`.
// The Tauri side is covered by apps/desktop's smoke test.
export const port = 5180;

export default defineConfig({
  testDir: "./e2e",
  testMatch: /\.spec\.ts$/,
  globalSetup: "./e2e/seed.ts",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    channel: process.env.E2E_BROWSER === "chromium" ? undefined : "chrome",
    viewport: { width: 1400, height: 900 },
    storageState: "e2e/.state.json",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `pnpm exec vite --port ${port} --strictPort`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
