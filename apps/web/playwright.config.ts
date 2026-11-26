import { defineConfig } from "@playwright/test";

// Runs against a dev server on its own port with its own data folder, so tests
// never touch the workspace you use. Locally it drives installed Chrome; CI
// sets E2E_BROWSER=chromium after `playwright install chromium`.
const port = 3100;
const seed = JSON.stringify({
  version: 2,
  revision: 0,
  workspaces: {},
  pageVersions: {},
  order: [],
  removed: [],
  lastOpened: null,
  profile: { name: "Mina Calder", handle: "mina", role: "Tester", focus: [], setupAt: "2026-01-01T00:00:00.000Z" },
});

export default defineConfig({
  // The same tests as the desktop app's pages (apps/app/e2e), on the Next.js server.
  testDir: "../app/e2e",
  testMatch: /\.spec\.ts$/,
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
    // Fresh data with a profile already set, so tests start past the welcome screen.
    command: `rm -rf .e2e-data && mkdir .e2e-data && echo '${seed}' > .e2e-data/workspace.json && HERMIONE_HOME=.e2e-data pnpm exec next dev --port ${port}`,
    url: `http://localhost:${port}/w/hermione/board`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
