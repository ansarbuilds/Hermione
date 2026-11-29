import { test, type Page } from "@playwright/test";

// `DOCS_SHOTS=1 pnpm exec playwright test docs-shots` captures every screen the
// docs site and README use, in light and dark, at 2x, into docs/screenshots/full.
// Then `node docs/site/shots-to-webp.mjs` turns them into the WebP files the guide links.
test.skip(!process.env.DOCS_SHOTS, "Only when DOCS_SHOTS=1");
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

const W = "/w/hermione";
const OUT = "../../docs/screenshots/full";

async function settle(page: Page, ms = 1200) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(ms);
}

async function shoot(page: Page, name: string, theme: string) {
  await page.mouse.move(1430, 890);
  await page.screenshot({ path: `${OUT}/${name}-${theme}.jpg`, type: "jpeg", quality: 82 });
}

const views: [string, string][] = [
  ["welcome", "/welcome"],
  ["home", W],
  ["board", `${W}/board`],
  ["backlog", `${W}/backlog`],
  ["issues", `${W}/issues`],
  ["issues-grouped", `${W}/issues?group=assignee`],
  ["issue", `${W}/issues/HER-1`],
  ["issue-epic", `${W}/issues/HER-6`],
  ["sprints", `${W}/sprints`],
  ["roadmap", `${W}/roadmap`],
  ["releases", `${W}/releases`],
  ["calendar", `${W}/calendar`],
  ["workload", `${W}/workload`],
  ["my-day", `${W}/my-day`],
  ["inbox", `${W}/inbox`],
  ["triage", `${W}/triage`],
  ["goals", `${W}/goals`],
  ["reports", `${W}/reports`],
  ["portfolio", `${W}/portfolio`],
  ["pages", `${W}/pages`],
  ["page", `${W}/pages/getting-started`],
  ["page-new", `${W}/pages/new`],
  ["settings", `${W}/settings`],
  ["settings-appearance", `${W}/settings?section=appearance`],
  ["settings-assistant", `${W}/settings?section=assistant`],
  ["settings-plan", `${W}/settings?section=plan`],
  ["settings-privacy", `${W}/settings?section=privacy`],
  ["settings-workflow", `${W}/settings?section=workflow`],
  ["settings-automations", `${W}/settings?section=automations`],
  ["settings-keyboard", `${W}/settings?section=keyboard`],
  ["settings-recurring", `${W}/settings?section=recurring`],
  ["settings-trash", `${W}/settings?section=trash`],
  ["settings-project", `${W}/settings?section=project`],
  ["settings-about", `${W}/settings?section=about`],
];

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.addInitScript((value) => {
        // Only on the first load, so a test can change the look and keep it.
        if (!localStorage.getItem("hermione-appearance-v3")) localStorage.setItem("hermione-appearance-v3", JSON.stringify({ theme: value, preset: "stone", accent: "theme", font: "theme", density: "comfortable" }));
      }, theme);
    });

    for (const [name, path] of views) {
      test(`${name}`, async ({ page }) => {
        await page.goto(path);
        await settle(page);
        await shoot(page, name, theme);
      });
    }

    test("assistant-create", async ({ page }) => {
      await page.goto(W);
      await settle(page);
      await page.keyboard.press("ControlOrMeta+j");
      await page.getByLabel("Message the assistant").fill("create a bug: export button does nothing, high priority, for @noah due friday");
      await page.keyboard.press("Enter");
      await page.locator(".bubble.bot").last().waitFor();
      await settle(page, 800);
      await shoot(page, "assistant-create", theme);
    });

    test("assistant-plan", async ({ page }) => {
      await page.goto(`${W}/board`);
      await settle(page);
      await page.keyboard.press("ControlOrMeta+j");
      await page.getByLabel("Message the assistant").fill("make HER-1 low priority; move HER-2 to in review; make HER-3 urgent; assign HER-4 to @priya; give HER-5 5 points; move HER-6 to done");
      await page.keyboard.press("Enter");
      await page.locator(".assistant-plan li").first().waitFor();
      await settle(page, 800);
      await shoot(page, "assistant-plan", theme);
    });

    test("assistant-summary", async ({ page }) => {
      await page.goto(`${W}/sprints`);
      await settle(page);
      await page.keyboard.press("ControlOrMeta+j");
      await page.getByLabel("Message the assistant").fill("how is the sprint going?");
      await page.keyboard.press("Enter");
      await page.locator(".bubble.bot").last().waitFor();
      await settle(page, 800);
      await shoot(page, "assistant-summary", theme);
    });

    test("command-palette", async ({ page }) => {
      await page.goto(`${W}/board`);
      await settle(page);
      await page.keyboard.press("ControlOrMeta+k");
      await page.keyboard.type("sprint");
      await settle(page, 600);
      await shoot(page, "command-palette", theme);
    });

    test("shortcuts", async ({ page }) => {
      await page.goto(`${W}/board`);
      await settle(page);
      await page.keyboard.press("?");
      await settle(page, 600);
      await shoot(page, "shortcuts", theme);
    });

    test("undo-history", async ({ page }) => {
      await page.goto(`${W}/issues/HER-4`);
      await settle(page);
      await page.getByRole("button", { name: /^Vote for this issue/ }).click();
      await page.keyboard.press("ControlOrMeta+Shift+h");
      await settle(page, 600);
      await shoot(page, "undo-history", theme);
    });

    test("diagrams", async ({ page }) => {
      await page.goto(`${W}/pages/new?template=blank`);
      await settle(page);
      await page.getByLabel("Title").fill("How sync works");
      await page.getByRole("textbox", { name: "Content" }).fill(
        "Every change is saved on this Mac first, then sent sealed through the relay.\n\n```mermaid\nflowchart LR\n  A[Edit on Mac] --> B{Online?}\n  B -->|yes| C[Relay]\n  B -->|no| D[Queue locally]\n  C --> E[iPad]\n```\n\n```mermaid\nsequenceDiagram\n  Mac->>Relay: Sealed change\n  Relay-->>iPad: Sealed change\n  iPad-->>Mac: Acknowledged\n```",
      );
      await page.getByRole("button", { name: "Create page" }).click();
      await page.locator(".diagram").first().waitFor();
      await settle(page);
      await shoot(page, "diagrams", theme);
    });

    test("visual-editor", async ({ page }) => {
      await page.goto(`${W}/pages/getting-started/edit`);
      await settle(page);
      const visual = page.getByRole("tab", { name: "Visual" });
      if (await visual.count()) await visual.click();
      await settle(page, 600);
      await shoot(page, "visual-editor", theme);
    });

    test("picture", async ({ page }) => {
      // A theme over the person's own picture: the frame and menus turn to glass.
      await page.goto(`${W}/settings?section=appearance`);
      await settle(page);
      await page.locator('input[type=file][accept="image/*"]').setInputFiles("e2e/fixtures/wallpaper.jpg");
      await settle(page, 800);
      await page.goto(`${W}/board`);
      await settle(page);
      await shoot(page, "picture", theme);
    });

    test("context-menu", async ({ page }) => {
      await page.goto(`${W}/board`);
      await settle(page);
      const card = page.locator(".card, [data-issue-key]").first();
      await card.click({ button: "right" });
      await settle(page, 500);
      await shoot(page, "context-menu", theme);
    });
  });
}
