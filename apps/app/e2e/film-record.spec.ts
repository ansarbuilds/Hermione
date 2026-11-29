import { test, type Page } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

// `FILM=1 pnpm exec playwright test film-record` records the launch film's
// footage: real interactions captured as a CDP screencast (JPEG frames with
// timestamps), assembled into 60 fps clips by film/scripts/assemble.mjs.
test.skip(!process.env.FILM, "Only when FILM=1");
test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
test.setTimeout(180_000);

const W = "/w/hermione";
const OUT = path.resolve(import.meta.dirname, "../../../film/footage");

const cursor = `
  window.addEventListener("DOMContentLoaded", () => {
    const el = document.createElement("div");
    el.id = "film-cursor";
    el.innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26"><path d="M4 2 L4 21 L9 16.5 L12.5 24 L15.6 22.6 L12.2 15.3 L19 15.3 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(el.style, { position: "fixed", left: "0", top: "0", zIndex: "2147483647", pointerEvents: "none", transform: "translate(-100px,-100px)", transition: "transform 16ms linear", filter: "drop-shadow(0 2px 3px rgba(0,0,0,.35))" });
    document.body.appendChild(el);
    window.addEventListener("mousemove", (e) => { el.style.transform = "translate(" + (e.clientX - 4) + "px," + (e.clientY - 2) + "px)"; }, true);
    window.addEventListener("mousedown", () => { el.firstChild.style.transform = "scale(.88)"; }, true);
    window.addEventListener("mouseup", () => { el.firstChild.style.transform = ""; }, true);
  });
`;

async function record(page: Page, name: string, body: () => Promise<void>) {
  const dir = path.join(OUT, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames: { file: string; t: number }[] = [];
  let n = 0;
  cdp.on("Page.screencastFrame", async (frame) => {
    const file = `${String(n++).padStart(5, "0")}.jpg`;
    writeFileSync(path.join(dir, file), Buffer.from(frame.data, "base64"));
    frames.push({ file, t: frame.metadata.timestamp ?? Date.now() / 1000 });
    await cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 3200, maxHeight: 2000, everyNthFrame: 1 });
  // A still frame at the start, so a clip never opens on a gap.
  await page.mouse.move(1500, 940);
  await page.waitForTimeout(600);
  await body();
  await page.waitForTimeout(900);
  await cdp.send("Page.stopScreencast");
  writeFileSync(path.join(dir, "frames.json"), JSON.stringify(frames));
}

async function glide(page: Page, x: number, y: number, steps = 40) {
  await page.mouse.move(x, y, { steps });
}

async function slowType(page: Page, text: string, delay = 38) {
  await page.keyboard.type(text, { delay });
}

for (const theme of ["dark", "light"] as const) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.addInitScript((value) => {
        // Only on the first load, so a clip can change the look and keep it.
        if (!localStorage.getItem("hermione-appearance-v3")) localStorage.setItem("hermione-appearance-v3", JSON.stringify({ theme: value, preset: "stone", accent: "theme", font: "theme", density: "comfortable" }));
      }, theme);
      await page.addInitScript(cursor);
    });

    test("home", async ({ page }) => {
      await page.goto(W);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(400);
      await record(page, `home-${theme}`, async () => {
        await page.reload();
        await page.waitForTimeout(2600);
        await glide(page, 760, 380, 60);
        await page.waitForTimeout(800);
        await page.mouse.wheel(0, 360);
        await page.waitForTimeout(1800);
      });
    });

    test("board", async ({ page }) => {
      await page.goto(`${W}/board`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1200);
      const card = page.locator("[data-issue-key='HER-8'], .card:has-text('HER-8')").first();
      const lane = page.locator(".column").nth(1);
      await record(page, `board-${theme}`, async () => {
        const from = await card.boundingBox();
        const to = await lane.boundingBox();
        if (!from || !to) return;
        await glide(page, from.x + from.width / 2, from.y + 30, 50);
        await page.waitForTimeout(400);
        await page.mouse.down();
        await glide(page, from.x + from.width / 2 + 40, from.y + 60, 12);
        await glide(page, to.x + to.width / 2, to.y + 260, 70);
        await page.waitForTimeout(300);
        await page.mouse.up();
        await page.waitForTimeout(1500);
        await glide(page, to.x + to.width / 2 + 120, to.y + 420, 40);
      });
    });

    test("issue", async ({ page }) => {
      await page.goto(`${W}/issues/HER-1`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1000);
      await record(page, `issue-${theme}`, async () => {
        await glide(page, 900, 420, 50);
        await page.waitForTimeout(600);
        for (let i = 0; i < 6; i++) {
          await page.mouse.wheel(0, 90);
          await page.waitForTimeout(220);
        }
        await page.waitForTimeout(1200);
      });
    });

    test("sprints", async ({ page }) => {
      await page.goto(`${W}/sprints`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1000);
      await record(page, `sprints-${theme}`, async () => {
        await glide(page, 1100, 360, 60);
        await page.waitForTimeout(1500);
        await page.mouse.wheel(0, 280);
        await page.waitForTimeout(1600);
      });
    });

    test("diagram-page", async ({ page }) => {
      await page.goto(`${W}/pages/new?template=blank`);
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Title").fill("How a change travels");
      await page.getByRole("textbox", { name: "Content" }).fill(
        "Every change is saved on this Mac first.\n\n```mermaid\nflowchart LR\n  A[Edit] --> B[Saved to your file]\n  B --> C{Backup}\n  C -->|daily| D[Snapshot]\n  C -->|export| E[Markdown zip]\n```\n\n## Why it matters\n\n- Nothing waits on a server\n- Undo reaches back thirty changes\n- Your data is one file you can copy",
      );
      await page.getByRole("button", { name: "Create page" }).click();
      await page.locator(".diagram").first().waitFor();
      await page.waitForTimeout(800);
      await record(page, `page-${theme}`, async () => {
        await page.reload();
        await page.waitForTimeout(2200);
        await glide(page, 980, 520, 60);
        await page.waitForTimeout(1400);
      });
    });

    test("assistant-create", async ({ page }) => {
      await page.goto(`${W}/board`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1000);
      await record(page, `assistant-create-${theme}`, async () => {
        await page.waitForTimeout(500);
        await page.keyboard.press("ControlOrMeta+j");
        await page.waitForTimeout(700);
        await slowType(page, "create a bug: export button does nothing, high priority, for @noah due friday");
        await page.waitForTimeout(400);
        await page.keyboard.press("Enter");
        await page.locator(".bubble.bot").last().waitFor();
        await page.waitForTimeout(1600);
      });
    });

    test("assistant-plan", async ({ page }) => {
      await page.goto(`${W}/board`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1000);
      await page.keyboard.press("ControlOrMeta+j");
      await page.waitForTimeout(500);
      await record(page, `assistant-plan-${theme}`, async () => {
        await slowType(page, "move HER-2 to done; make HER-3 urgent; assign HER-5 to @priya; give HER-8 5 points; make HER-1 low priority; move HER-6 to in review", 26);
        await page.keyboard.press("Enter");
        await page.locator(".assistant-plan li").first().waitFor();
        await page.waitForTimeout(1200);
        const apply = page.getByRole("button", { name: /^Apply/ });
        const box = await apply.boundingBox();
        if (box) {
          await glide(page, box.x + box.width / 2, box.y + box.height / 2, 45);
          await page.waitForTimeout(350);
          await apply.click();
        }
        await page.waitForTimeout(2200);
      });
    });

    test("palette", async ({ page }) => {
      await page.goto(`${W}/board`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1000);
      await record(page, `palette-${theme}`, async () => {
        await page.keyboard.press("ControlOrMeta+k");
        await page.waitForTimeout(600);
        await slowType(page, "roadmap", 70);
        await page.waitForTimeout(900);
        await page.keyboard.press("Enter");
        await page.waitForTimeout(2200);
      });
    });

    test("themes", async ({ page }) => {
      // Theme cards in Appearance, then the board over a picture.
      await page.goto(`${W}/settings?section=appearance`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1000);
      await record(page, `themes-${theme}`, async () => {
        for (const name of ["Paper", "Harbour", "Terminal", "Stone"]) {
          const card = page.locator(".theme-pick", { hasText: name });
          const box = await card.boundingBox();
          if (!box) continue;
          await glide(page, box.x + box.width / 2, box.y + 46, 28);
          await page.waitForTimeout(220);
          await card.click();
          await page.waitForTimeout(900);
        }
        await page.locator('input[type=file][accept="image/*"]').setInputFiles("e2e/fixtures/wallpaper.jpg");
        await page.waitForTimeout(900);
        await page.goto(`${W}/board`);
        await page.waitForTimeout(1800);
        const card = page.locator(".card").nth(2);
        const box = await card.boundingBox();
        if (box) {
          await glide(page, box.x + 80, box.y + 24, 40);
          await page.mouse.click(box.x + 80, box.y + 24, { button: "right" });
          await page.waitForTimeout(1400);
          await page.keyboard.press("Escape");
        }
      });
    });

    test("models", async ({ page }) => {
      await page.goto(`${W}/settings?section=assistant`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1000);
      await record(page, `models-${theme}`, async () => {
        await glide(page, 1000, 480, 60);
        await page.waitForTimeout(800);
        await page.mouse.wheel(0, 300);
        await page.waitForTimeout(1600);
      });
    });
  });
}
