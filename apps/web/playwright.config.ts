import { defineConfig } from "@playwright/test";

// Runs against a dev server on its own port with its own data folder, so tests
// never touch the workspace you use. Locally it drives installed Chrome; CI
// sets E2E_BROWSER=chromium after `playwright install chromium`.
const port = 3100;

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  // The dev server compiles each route on its first visit.
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    channel: process.env.E2E_BROWSER === "chromium" ? undefined : "chrome",
    viewport: { width: 1400, height: 900 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `rm -rf .e2e-data && HERMIONE_HOME=.e2e-data pnpm exec next dev --port ${port}`,
    url: `http://localhost:${port}/w/hermione/board`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
