import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

// Every test also fails on an uncaught error or a console error in the page,
// which a passing click-through would otherwise hide.
const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`uncaught: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()} (${message.location().url})`);
    });
    // A change saves a moment after it shows (packages/core/src/live.ts). Leaving
    // the page in that moment drops it, which on a slow CI machine made later
    // steps look for things that were never saved. Wait for saves first, as a
    // person would see "saving" finish.
    const settled = async () => {
      if (page.url() === "about:blank") return;
      await page.waitForFunction(() => document.documentElement.dataset.saving !== "busy", undefined, { timeout: 15_000 }).catch(() => {});
    };
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (...args: Parameters<Page["goto"]>) => {
      await settled();
      return goto(...args);
    };
    page.reload = async (...args: Parameters<Page["reload"]>) => {
      await settled();
      return reload(...args);
    };
    await use(page);
    await settled();
    expect(errors).toEqual([]);
  },
});

const W = "/w/hermione";

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Let entrance animations finish so contrast checks see final colours.
  await page.waitForTimeout(900);
}

test.describe("accessibility", () => {
  for (const path of ["/", W, `${W}/board`, `${W}/issues`, `${W}/issues/HER-1`, `${W}/backlog`, `${W}/sprints`, `${W}/pages/getting-started`, `${W}/settings`, `${W}/settings?section=plan`, `${W}/settings?section=assistant`, `${W}/settings?section=privacy`, `${W}/settings?section=about`, `${W}/inbox`, `${W}/triage`, `${W}/settings?section=recurring`, `${W}/issues?group=assignee`, `${W}/calendar`, `${W}/roadmap`, `${W}/workload`, `${W}/my-day`, `${W}/settings?section=trash`, `${W}/settings?section=project`, `${W}/portfolio`, `${W}/goals`, `${W}/settings?section=workflow`, `${W}/settings?section=automations`, `${W}/issues/HER-6`, `${W}/pages/new`, `${W}/pages?label=design`, `${W}/reports`, `${W}/settings?section=keyboard`]) {
    test(`no serious problems on ${path}`, async ({ page }) => {
      await page.goto(path);
      await settle(page);
      // The landing page's floating chips fade in late; measure them at rest.
      if (path === "/") await page.waitForTimeout(2500);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const serious = results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
      expect(serious.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    });
  }
});

test("the calendar shows a month and moves between months", async ({ page }) => {
  await page.goto(`${W}/calendar`);
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  const grid = page.locator(".calendar-grid");
  const first = await grid.getAttribute("aria-label");
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(grid).not.toHaveAttribute("aria-label", first!);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(grid).toHaveAttribute("aria-label", first!);
  await expect(page.locator(".calendar-day[data-today]")).toHaveCount(1);
});

test("the workload shows open points per person and links to their issues", async ({ page }) => {
  await page.goto(`${W}/workload`);
  await expect(page.getByRole("heading", { name: "Workload", level: 1 })).toBeVisible();
  const cell = page.locator(".workload-cell").first();
  await expect(cell).toContainText("pts");
  await cell.click();
  await expect(page).toHaveURL(/\/issues\?assignee=/);
  await expect(page.locator("tbody tr").first()).toBeVisible();
});

test("My day: add an issue, reorder, keep it after a reload, and tick it done", async ({ page }) => {
  await page.goto(`${W}/my-day`);
  await expect(page.getByRole("heading", { name: "My day", level: 1 })).toBeVisible();
  const add = page.getByRole("button", { name: /^Add HER-\d+ to My day$/ });
  const first = (await add.first().getAttribute("aria-label"))!.match(/HER-\d+/)![0];
  await add.first().click();
  const today = page.getByRole("region", { name: "Today" });
  await expect(today.getByRole("link", { name: first })).toBeVisible();
  await page.reload();
  await expect(today.getByRole("link", { name: first })).toBeVisible();
  await today.getByRole("checkbox", { name: `Mark ${first} done` }).check();
  await expect(today).toContainText("1 of 1 done");
  await expect(page.getByText("All done for today.")).toBeVisible();
});

test("⌘K filters by kind, and a command run from it shows under Recent", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByLabel("Search issues, pages and commands");
  await input.fill(">sidebar");
  const options = page.getByRole("option");
  await expect(options.first()).toContainText("Collapse or expand the sidebar");
  await expect(page.locator(".palette-kind").filter({ hasNotText: "Command" })).toHaveCount(0);
  await input.fill("");
  await input.press("Tab");
  await expect(page.getByRole("radio", { name: "Issues" })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".palette-kind").first()).toHaveText("Issue");
  await page.getByRole("radio", { name: "Views" }).click();
  await page.getByRole("option", { name: /Calendar/ }).click();
  await expect(page).toHaveURL(/\/calendar$/);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator(".palette-section").first()).toHaveText("Recent");
  await expect(options.first()).toContainText("Calendar");
});

test("⌘K reaches settings by what they do, and changes appearance", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByLabel("Search issues, pages and commands");
  await input.fill("compact");
  await expect(page.getByRole("option").first()).toContainText("Density: Compact");
  await input.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await page.keyboard.press("ControlOrMeta+k");
  await input.fill("billing");
  await expect(page.getByRole("option").first()).toContainText("Settings: Plan and licence");
  await input.press("Enter");
  await expect(page).toHaveURL(/section=plan/);
  await page.keyboard.press("ControlOrMeta+k");
  await input.fill("comfortable");
  await input.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-density", "comfortable");
});

test("a timer runs from the work log, shows in the sidebar, and logs time when stopped", async ({ page }) => {
  await page.goto(`${W}/issues/HER-2`);
  await settle(page);
  await page.getByRole("tab", { name: /Work log/ }).click();
  await page.getByRole("button", { name: "Start timer" }).click();
  const chip = page.locator(".timer-chip");
  await expect(chip).toContainText("HER-2");
  await page.reload();
  await expect(chip).toContainText("HER-2");
  await chip.getByRole("button", { name: /Stop the timer on HER-2/ }).click();
  await expect(chip).toHaveCount(0);
  await expect(page.getByText("1 min logged on HER-2.")).toBeVisible();
  await page.getByRole("tab", { name: /Work log/ }).click();
  await expect(page.locator(".worklog-list")).toContainText("Timer");
});

test("a to-do line in a description becomes a child issue, and child issues reorder", async ({ page }) => {
  await page.goto(`${W}/issues/new`);
  await settle(page);
  await page.getByLabel("Summary").fill("Launch checklist");
  await page.locator("textarea[name=description]").fill("- [ ] Write the launch post\n- [ ] Tell the beta testers");
  await page.getByRole("button", { name: "Create issue" }).click();
  await expect(page).toHaveURL(/\/issues\/HER-\d+$/);
  await page.getByRole("button", { name: "Make “Write the launch post” an issue" }).click();
  await expect(page.getByText(/HER-\d+ created from the list\./)).toBeVisible();
  const children = page.locator("[aria-labelledby=children-title] .checklist li");
  await expect(children).toHaveCount(1);
  await expect(children.first()).toContainText("Write the launch post");
  await expect(page.getByRole("button", { name: "Make “Write the launch post” an issue" })).toHaveCount(0);
  await page.getByRole("button", { name: "Make “Tell the beta testers” an issue" }).click();
  await expect(children).toHaveCount(2);
  const firstKey = (await children.first().locator("a.mono").textContent())!;
  await page.getByRole("button", { name: `Move ${firstKey} down` }).click();
  await expect(children.nth(1).locator("a.mono")).toHaveText(firstKey);
});

test("a comment gets a reaction and the issue a vote, each taken back with a second click", async ({ page }) => {
  await page.goto(`${W}/issues/HER-3`);
  await settle(page);
  const vote = page.getByRole("button", { name: /^Vote 0 votes$/ });
  await vote.click();
  await expect(page.getByRole("button", { name: /^Voted 1 vote$/ })).toBeVisible();
  await page.getByRole("button", { name: /^Voted / }).click();
  await expect(page.getByRole("button", { name: /^Vote 0 votes$/ })).toBeVisible();
  await page.getByRole("textbox", { name: "Add a comment" }).fill("Nice work on this");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const comment = page.locator(".comments li", { hasText: "Nice work on this" });
  await comment.getByRole("button", { name: "Add a reaction" }).click();
  await comment.getByRole("button", { name: "React with 🎉" }).click();
  await expect(comment.locator(".reaction[aria-pressed=true]")).toContainText("1");
  await comment.locator(".reaction[aria-pressed=true]").click();
  await expect(comment.locator(".reaction[aria-pressed=true]")).toHaveCount(0);
});

test("a deleted issue waits in the Trash and comes back with Restore", async ({ page }) => {
  await page.goto(`${W}/issues/new`);
  await settle(page);
  await page.getByLabel("Summary").fill("Throwaway idea");
  await page.getByRole("button", { name: "Create issue" }).click();
  await expect(page).toHaveURL(/\/issues\/HER-\d+$/);
  const key = page.url().match(/HER-\d+/)![0];
  await page.locator(".issue-actions, .page-header").getByRole("button", { name: "Delete", exact: true }).first().click();
  await expect(page.getByText(`Move ${key} to the Trash?`)).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).first().click();
  await expect(page).toHaveURL(/\/issues$/);
  await page.goto(`${W}/settings?section=trash`);
  const row = page.locator(".settings-list li", { hasText: "Throwaway idea" });
  await expect(row).toContainText("30 days left");
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText(`${key} restored.`)).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.goto(`${W}/issues/${key}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Throwaway idea");
});

test("the undo history lists recent changes and jumps back past several", async ({ page }) => {
  await page.goto(`${W}/issues/HER-4`);
  await settle(page);
  const priority = page.getByRole("button", { name: /^Priority: / });
  await priority.click();
  await page.getByRole("option", { name: "Lowest" }).click();
  await expect(page.getByRole("button", { name: "Priority: Lowest" })).toBeVisible();
  await page.getByRole("button", { name: "Vote 0 votes" }).click();
  await expect(page.getByRole("button", { name: /^Voted / })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+h");
  const dialog = page.getByRole("dialog", { name: "History" });
  await expect(dialog.getByRole("button").nth(1)).toContainText("Voted on HER-4");
  await dialog.getByRole("button", { name: "Undo back to before Changed priority on HER-4 (2 changes)" }).click();
  await expect(page.getByText("Went back to before “Changed priority on HER-4”.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Vote 0 votes" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Priority: / })).not.toHaveText(/Lowest/);
  await expect(dialog.locator("li[data-undone]")).toHaveCount(2);
});

test("a project gets an icon and colour, and can be archived and restored", async ({ page }) => {
  await page.goto(`${W}/settings?section=project`);
  await settle(page);
  await page.getByRole("radio", { name: "🚀" }).click();
  const badge = page.locator(".side-project .project-badge");
  await expect(badge).toHaveText("🚀");
  await page.getByRole("radio", { name: "Rose" }).click();
  await expect(badge).toHaveAttribute("data-color", "rose");
  await page.getByRole("button", { name: "Archive project" }).click();
  await expect(page.locator(".side-project")).toContainText("Archived");
  await page.getByRole("button", { name: "Restore project" }).click();
  await expect(page.locator(".side-project")).toContainText("Software project");
  await page.getByRole("radio", { name: /^The key/ }).click();
  await page.getByRole("radio", { name: "The accent colour" }).click();
  await expect(badge).toHaveText("HE");
});

test("All projects shows each project with its numbers and opens it", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  await page.locator(".side-project").click();
  await page.getByRole("menuitem", { name: "All projects" }).click();
  await expect(page.getByRole("heading", { name: "All projects", level: 1 })).toBeVisible();
  const card = page.locator(".portfolio-card").first();
  await expect(card.locator(".portfolio-stats")).toContainText("Open");
  await card.locator(".portfolio-title").click();
  await expect(page).toHaveURL(/\/w\/[^/]+$/);
});

test("a goal links an epic and shows its progress", async ({ page }) => {
  await page.goto(`${W}/goals`);
  await settle(page);
  await page.getByLabel("New goal").fill("Launch the public beta");
  await page.getByRole("button", { name: "Add goal" }).click();
  const card = page.locator(".goal-card", { hasText: "Launch the public beta" });
  await expect(card).toContainText("No epics linked yet.");
  await card.getByRole("button", { name: /Link an epic to Launch the public beta/ }).click();
  await page.getByRole("option", { name: /HER-1 / }).click();
  await expect(card.locator(".goal-epics")).toContainText("HER-1");
  await expect(card.locator(".goal-percent")).toHaveText(/\d+%/);
});

test("a status rule asks for an assignee before an issue can move in", async ({ page }) => {
  await page.goto(`${W}/settings?section=workflow`);
  await settle(page);
  const review = page.locator(".settings-list li").filter({ has: page.getByRole("textbox", { name: /^Name of / }) }).nth(2);
  const name = (await review.getByRole("textbox").inputValue()).trim();
  await review.getByRole("button", { name: `Rules for ${name}` }).click();
  await review.getByRole("checkbox", { name: "Assignee" }).check();
  await expect(page.getByText("Rules saved.")).toBeVisible();
  await expect(review.locator(".rule-chip")).toBeVisible();
  await page.goto(`${W}/issues/new`);
  await page.getByLabel("Summary").fill("Nobody owns this yet");
  await page.getByRole("button", { name: "Create issue" }).click();
  await expect(page).toHaveURL(/\/issues\/HER-\d+$/);
  await page.getByRole("button", { name: /^Status: / }).click();
  await page.getByRole("option", { name }).click();
  await expect(page.getByText(new RegExp(`needs an assignee before it can move to ${name}`))).toBeVisible();
  await page.goto(`${W}/settings?section=workflow`);
  await review.getByRole("button", { name: `Rules for ${name}` }).click();
  await review.getByRole("checkbox", { name: "Assignee" }).uncheck();
  await expect(review.locator(".rule-chip")).toHaveCount(0);
});

test("an automation sets priority on new issues with a label, and can be turned off", async ({ page }) => {
  await page.goto(`${W}/settings?section=automations`);
  await settle(page);
  await page.getByLabel("Only with this label").fill("urgent-e2e");
  await page.locator(".automation-builder").getByRole("button", { name: "Priority: High" }).click();
  await page.getByRole("option", { name: "Highest" }).click();
  await page.getByRole("button", { name: "Add rule" }).click();
  const rule = page.locator(".settings-list li", { hasText: "urgent-e2e" });
  await expect(rule).toContainText("When an issue is created with the label urgent-e2e, set priority to highest.");
  await page.goto(`${W}/issues/new`);
  await page.getByLabel("Summary").fill("Server is on fire");
  await page.getByLabel("Labels").fill("urgent-e2e");
  await page.getByRole("button", { name: "Create issue" }).click();
  await expect(page).toHaveURL(/\/issues\/HER-\d+$/);
  await expect(page.getByRole("button", { name: "Priority: Highest" })).toBeVisible();
  await page.goto(`${W}/settings?section=automations`);
  await rule.getByRole("switch").click();
  await expect(rule).toContainText("Off");
  await rule.getByRole("button", { name: /^Delete the rule/ }).click();
  await expect(rule).toHaveCount(0);
});

test("quick add puts a new issue on the board", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  await page.getByRole("button", { name: "Add issue" }).first().click();
  await page.getByLabel("New issue in To do").fill("Written by the end-to-end test");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Written by the end-to-end test" })).toBeVisible();
});

test("a whole card opens its peek, with the latest comments", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  // Anywhere but a link: the card itself opens the peek.
  await page.locator("[data-card-id]").filter({ hasText: "HER-2" }).locator(".card-top").click();
  const peek = page.locator(".peek-panel");
  await expect(peek).toContainText("Model an issue from key to labels");
  await expect(peek.locator(".peek-comments")).toContainText("Recent comments");
  await expect(peek.locator(".peek-comments")).toContainText("Issue keys are");
  await peek.locator(".peek-head .icon-button").click();
  await expect(page.locator(".peek-panel")).toHaveCount(0);
});

test("the board's backlog moves a picked issue into the sprint", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  const row = page.locator(".backlog-row").filter({ hasText: "HER-6" });
  await expect(row).toBeVisible();
  await row.locator(".backlog-pick").check();
  await page.locator(".backlog-actions").getByRole("button", { name: /^Move to / }).click();
  await expect(page.locator(".backlog-row").filter({ hasText: "HER-6" })).toHaveCount(0);
  await expect(page.locator("[data-card-id]").filter({ hasText: "HER-6" })).toBeVisible();
});

test("a card moves with the keyboard and can be undone", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  const card = page.locator("[data-card-id]").filter({ hasText: "HER-8" });
  await card.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("[data-card-id]").filter({ hasText: "HER-8" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByRole("region", { name: "In progress" }).filter({ hasText: "HER-8" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("region", { name: "To do" }).filter({ hasText: "HER-8" })).toBeVisible();
});

test("a card's right-click menu moves it, and the keyboard opens the same menu", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  await page.locator("[data-card-id]").filter({ hasText: "HER-8" }).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Actions for HER-8" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Status" }).click();
  await page.getByRole("menu", { name: "Move HER-8 to" }).getByRole("menuitem", { name: "In progress" }).click();
  await expect(page.getByRole("region", { name: "In progress" }).filter({ hasText: "HER-8" })).toBeVisible();
  // Shift+F10 opens it from the keyboard; arrows reach "Status" and its list.
  await page.locator("[data-card-id]").filter({ hasText: "HER-8" }).focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menu", { name: "Actions for HER-8" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("menu", { name: "Move HER-8 to" }).getByRole("menuitem", { name: "To do" }).press("Enter");
  await expect(page.getByRole("region", { name: "To do" }).filter({ hasText: "HER-8" })).toBeVisible();
  await page.goto(`${W}/pages`);
  await settle(page);
  await page.locator('[data-menu="page"]').first().click({ button: "right" });
  await expect(page.getByRole("menu", { name: /^Actions for / }).getByRole("menuitem", { name: "Copy link" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("several cards picked with Shift-click and X move together", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  // Two cards from whichever column has at least two, so this doesn't lean on the sample data's layout.
  const columns = page.locator("section.column");
  let home = "";
  for (let i = 0; i < (await columns.count()); i++) {
    if ((await columns.nth(i).locator("[data-card-id]").count()) >= 2) {
      home = (await columns.nth(i).getAttribute("aria-label"))!;
      break;
    }
  }
  const todo = page.getByRole("region", { name: home, exact: true });
  const cards = todo.locator("[data-card-id]");
  const first = (await cards.nth(0).locator(".card-top .mono").innerText()).trim();
  const second = (await cards.nth(1).locator(".card-top .mono").innerText()).trim();
  const away = home === "In progress" ? "To do" : "In progress";
  await cards.nth(0).locator(".card-top").click({ modifiers: ["Shift"] });
  await page.locator("[data-card-id]").filter({ hasText: second }).focus();
  await page.keyboard.press("x");
  const bar = page.getByRole("toolbar", { name: "2 selected" });
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: /^Move selected to/ }).click();
  await page.getByRole("option", { name: away, exact: true }).click();
  const doing = page.getByRole("region", { name: away, exact: true });
  await expect(doing.locator("[data-card-id]").filter({ hasText: first })).toBeVisible();
  await expect(doing.locator("[data-card-id]").filter({ hasText: second })).toBeVisible();
  // Still selected, so they go back together.
  await bar.getByRole("button", { name: /^Move selected to/ }).click();
  await page.getByRole("option", { name: home, exact: true }).click();
  await expect(todo.locator("[data-card-id]").filter({ hasText: first })).toBeVisible();
  await expect(todo.locator("[data-card-id]").filter({ hasText: second })).toBeVisible();
  await bar.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByRole("toolbar", { name: /selected$/ })).toHaveCount(0);
});

test("an issue mentioned in a comment lists where it was mentioned", async ({ page }) => {
  await page.goto(`${W}/issues/HER-5`);
  await settle(page);
  await page.getByRole("textbox", { name: "Add a comment" }).fill("This waits on HER-6");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.locator(".comments").getByText("This waits on")).toBeVisible();
  await page.goto(`${W}/issues/HER-6`);
  await settle(page);
  const linked = page.getByRole("region", { name: /Linked from/ });
  await expect(linked.getByRole("link", { name: /HER-5.*in a comment/ })).toBeVisible();
  await linked.getByRole("link", { name: /HER-5/ }).click();
  await expect(page).toHaveURL(/issues\/HER-5$/);
});

test("an issue's priority changes in place and a comment is added", async ({ page }) => {
  await page.goto(`${W}/issues/HER-3`);
  await settle(page);
  await page.getByRole("button", { name: "Priority: High" }).click();
  await page.getByRole("option", { name: "Highest" }).click();
  await expect(page.getByRole("button", { name: "Priority: Highest" })).toBeVisible();
  await page.getByRole("textbox", { name: "Add a comment" }).fill("Looks good to me, @jules");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.locator(".comments").getByText("Looks good to me")).toBeVisible();
  await page.getByRole("tab", { name: /History/ }).click();
  await expect(page.locator(".activity")).toContainText("priority");
});

test("Cmd-K finds an issue by text in its description", async ({ page }) => {
  await page.goto(W);
  await settle(page);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Search issues, pages and commands").fill("drizzle");
  await expect(page.getByRole("option", { name: /HER-9/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/issues\/HER-9$/);
});

test("board filters can be saved as a view and applied again", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  const mine = page.getByRole("button", { name: "Only my issues" });
  await mine.click();
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByLabel("View name").fill("Just mine");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const view = page.locator(".board-toolbar").getByRole("button", { name: "Just mine", exact: true });
  await expect(view).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(mine).toHaveAttribute("aria-pressed", "false");
  await view.click();
  await expect(mine).toHaveAttribute("aria-pressed", "true");
  await page.goto(`${W}/issues`);
  await expect(page.locator(".views")).not.toContainText("Just mine");
});

test("a sprint is planned, and the active one completes with a report", async ({ page }) => {
  await page.goto(`${W}/sprints`);
  await settle(page);
  await page.getByRole("button", { name: "Plan a sprint" }).click();
  await page.getByRole("button", { name: "Create sprint" }).click();
  await expect(page.getByRole("region", { name: "Sprint 2" })).toBeVisible();
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await page.getByRole("button", { name: "Complete sprint" }).click();
  const report = page.locator(".plain-list").getByRole("link", { name: /Foundation/ });
  await expect(report).toBeVisible();
  await report.click();
  await expect(page).toHaveURL(/\/sprints\/[^/]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Foundation" })).toBeVisible();
  await expect(page.getByText("Carried over")).toBeVisible();
});

test("a page starts from a template", async ({ page }) => {
  await page.goto(`${W}/pages/new`);
  await settle(page);
  await page.getByRole("link", { name: /Decision record/ }).click();
  await page.getByLabel("Title").fill("Decision: keep data local");
  await page.getByRole("button", { name: "Create page" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Decision: keep data local" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Consequences" })).toBeVisible();
});

test("a page shows a live issue list from a /issues line", async ({ page }) => {
  await page.goto(`${W}/pages/new?template=blank`);
  await settle(page);
  await page.getByLabel("Title").fill("Open bugs");
  await page.getByRole("textbox", { name: "Content" }).fill("Bugs we still have:\n\n/issues type:bug is:open\n\nThat's all.");
  await page.getByRole("button", { name: "Create page" }).click();
  const list = page.getByRole("figure", { name: "Issues: type:bug is:open" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("link", { name: "Open in Issues" })).toHaveAttribute("href", /q=type%3Abug%20is%3Aopen/);
  expect(await list.locator("li").count()).toBeGreaterThan(0);
});

test("a page draws Mermaid flowcharts and sequence diagrams, and keeps other kinds as text", async ({ page }) => {
  await page.goto(`${W}/pages/new?template=blank`);
  await settle(page);
  await page.getByLabel("Title").fill("How sync works");
  await page.getByRole("textbox", { name: "Content" }).fill(
    "```mermaid\nflowchart LR\n  A[Edit] --> B{Online?}\n  B -->|yes| C[Relay]\n  B -->|no| D[Wi-Fi]\n```\n\n```mermaid\nsequenceDiagram\n  Mac->>Relay: Sealed change\n  Relay-->>iPad: Sealed change\n```\n\n```mermaid\npie title Pets\n  \"Dogs\": 3\n```",
  );
  await page.getByRole("button", { name: "Create page" }).click();
  const flow = page.getByRole("img", { name: /^Flowchart with 4 steps and 3 links: Edit, Online\?, Relay, Wi-Fi/ });
  await expect(flow).toBeVisible();
  await expect(flow.locator("text", { hasText: "yes" })).toHaveCount(1);
  await expect(page.getByRole("img", { name: "Sequence diagram between Mac, Relay, iPad, 2 messages" })).toBeVisible();
  await expect(page.getByText("“pie” diagrams aren't drawn in Hermione yet.")).toBeVisible();
  await settle(page);
  const results = await new AxeBuilder({ page }).include(".diagram").withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => `${node.target.join(" ")} ${node.any[0]?.message ?? ""}`).slice(0, 3).join(" | ")}`)).toEqual([]);
});

test("Visual mode shows a page formatted and edits one block's Markdown at a time", async ({ page }) => {
  await page.goto(`${W}/pages/new?template=blank`);
  await settle(page);
  await page.getByLabel("Title").fill("Written visually");
  await page.getByRole("tab", { name: "Visual" }).click();
  const visual = page.getByRole("group", { name: "Content, visual" });
  await visual.getByRole("button", { name: "Add a block" }).click();
  const block = page.getByRole("textbox", { name: "Content, this block" });
  await block.fill("## Plan");
  await block.press("Escape");
  await expect(visual.getByRole("heading", { name: /^Plan(Link|$)/ })).toBeVisible();
  await visual.getByRole("button", { name: "Add a block" }).click();
  await block.fill("Ship it **soon**.\n\n```\na\n\nb\n```");
  await block.press("Escape");
  await expect(visual.locator("strong", { hasText: "soon" })).toBeVisible();
  // A code fence with a blank line inside stays one block.
  await expect(visual.locator(".md-block")).toHaveCount(3);
  await settle(page);
  const axe = await new AxeBuilder({ page }).include(".md-visual").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 2).join(" | ")}`)).toEqual([]);
  await visual.getByRole("button", { name: "Edit block: Plan" }).click();
  await expect(block).toHaveValue("## Plan");
  await block.fill("## Plan B");
  await block.press("Escape");
  await expect(visual.getByRole("heading", { name: /^Plan B/ })).toBeVisible();
  // Write mode shows the whole Markdown, unchanged around the edit.
  await page.getByRole("tab", { name: "Write" }).click();
  await expect(page.getByRole("textbox", { name: "Content" })).toHaveValue("## Plan B\n\nShip it **soon**.\n\n```\na\n\nb\n```");
  await page.getByRole("tab", { name: "Visual" }).click();
  await page.getByRole("button", { name: "Create page" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Written visually" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Plan B/ })).toBeVisible();
  await expect(page.locator("article strong", { hasText: "soon" })).toBeVisible();
  // The choice is remembered; put it back for the other tests.
  await page.evaluate(() => localStorage.removeItem("hermione.editor-mode"));
});

test("a page saved as a template starts new pages, and the template can be removed", async ({ page }) => {
  await page.goto(`${W}/pages/getting-started`);
  await settle(page);
  await page.getByRole("button", { name: "Save as template" }).click();
  await page.getByRole("textbox", { name: "Template name" }).fill("Team onboarding");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save as template" })).toBeVisible();
  await page.goto(`${W}/pages/new`);
  await settle(page);
  await page.getByRole("link", { name: /Team onboarding/ }).click();
  await expect(page.getByRole("textbox", { name: "Content" })).not.toHaveValue("");
  await page.goto(`${W}/pages/new`);
  await settle(page);
  await page.getByRole("button", { name: "Delete the template Team onboarding" }).click();
  await expect(page.getByRole("link", { name: /Team onboarding/ })).toHaveCount(0);
});

test("a page gets labels, the list filters by them, and its author can make it private", async ({ page }) => {
  await page.goto(`${W}/pages/new?template=blank`);
  await settle(page);
  await page.getByLabel("Title").fill("Design principles");
  await page.getByRole("textbox", { name: "Content" }).fill("Clarity first.");
  await page.getByRole("button", { name: "Create page" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Design principles" })).toBeVisible();
  await page.getByRole("button", { name: "Add labels" }).click();
  await page.getByRole("textbox", { name: "Page labels, separated by commas" }).fill("design, principles");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("link", { name: "#design" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Private" }).check();
  await expect(page.getByText("Private, only you can see it")).toBeVisible();
  await page.goto(`${W}/pages`);
  await settle(page);
  await page.getByRole("navigation", { name: "Filter pages by label" }).getByRole("link", { name: "#design" }).click();
  await expect(page).toHaveURL(/label=design/);
  const list = page.locator(".page-index");
  await expect(list.getByRole("link", { name: /Design principles/ })).toBeVisible();
  await expect(list.getByText("Private")).toBeVisible();
  await expect(list.locator("li")).toHaveCount(1);
});

test("a page exports as a Markdown file and opens the print dialog for PDF", async ({ page }) => {
  await page.goto(`${W}/pages/getting-started`);
  await settle(page);
  const title = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  await page.locator(".page-export summary").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Markdown file (.md)" }).click()]);
  expect(download.suggestedFilename()).toBe(`${title}.md`);
  const text = await (await download.createReadStream()).toArray().then((parts) => Buffer.concat(parts).toString("utf8"));
  expect(text.startsWith(`# ${title}\n\n`)).toBe(true);
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => void ((window as unknown as { printed: number }).printed += 1);
  });
  await page.locator(".page-export summary").click();
  await page.getByRole("button", { name: /^PDF/ }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
});

test("everything exports as a zip of Markdown files", async ({ page }) => {
  await page.goto(`${W}/settings?section=data`);
  await settle(page);
  const control = page.getByRole("link", { name: /Markdown folder/ }).or(page.getByRole("button", { name: /Markdown folder/ }));
  const [download] = await Promise.all([page.waitForEvent("download"), control.click()]);
  expect(download.suggestedFilename()).toMatch(/-markdown-\d{4}-\d{2}-\d{2}\.zip$/);
  const bytes = await (await download.createReadStream()).toArray().then((parts) => Buffer.concat(parts));
  expect(bytes.readUInt32LE(0)).toBe(0x04034b50);
  const text = bytes.toString("utf8");
  expect(text).toContain("/Issues/HER-1 ");
  expect(text).toContain("/README.md");
});

test("a Trello board export imports as issues", async ({ page }) => {
  await page.goto(`${W}/settings?section=data`);
  await settle(page);
  const board = { lists: [{ id: "l", name: "Doing" }], labels: [], members: [], cards: [{ name: "Imported from the Trello board", idList: "l", desc: "Card text" }] };
  await page.locator("#csv-import").setInputFiles({ name: "board.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(board)) });
  await expect(page.getByText("Imported 1 issues from Trello.")).toBeVisible();
  await page.goto(`${W}/issues?q=${encodeURIComponent('"Imported from the Trello board"')}`);
  await settle(page);
  await expect(page.getByRole("link", { name: "Imported from the Trello board" })).toBeVisible();
});

test("reports show flow and cycle times, and the range changes", async ({ page }) => {
  // From the issue list, not the board: on the web server an earlier test may have completed the sprint.
  await page.goto(`${W}/issues`);
  await settle(page);
  // Finish one issue so this run has something to measure.
  await page.locator('[data-menu="issue"][data-menu-key="HER-8"]').first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Status" }).click();
  await page.getByRole("menu", { name: "Move HER-8 to" }).getByRole("menuitem", { name: "Done" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: /Reports/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Cumulative flow/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "Created and resolved issues per week" })).toBeVisible();
  await expect(page.getByRole("link", { name: /HER-8/ })).toBeVisible();
  await page.getByRole("navigation", { name: "Time range" }).getByRole("link", { name: "90 days" }).click();
  await expect(page).toHaveURL(/range=90/);
  await expect(page.getByText("Issues finished in 90 days")).toBeVisible();
  // Put HER-8 back where the other tests expect it.
  await page.goto(`${W}/issues`);
  await settle(page);
  await page.locator('[data-menu="issue"][data-menu-key="HER-8"]').first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Status" }).click();
  await page.getByRole("menu", { name: "Move HER-8 to" }).getByRole("menuitem", { name: "To do" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("G then T opens Reports, and a shortcut can be changed and put back", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  await page.locator("body").press("g");
  await page.locator("body").press("t");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await page.goto(`${W}/settings?section=keyboard`);
  await settle(page);
  await page.getByRole("button", { name: "Change the keys for Reports" }).click();
  const input = page.getByRole("button", { name: /^New keys for Reports/ });
  await input.press("g");
  await input.press("b");
  await expect(page.getByRole("alert").filter({ hasText: "Already used by “Board”." })).toBeVisible();
  await input.press("Backspace");
  await input.press("y");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "Put back the usual keys for Reports" })).toBeVisible();
  await page.goto(`${W}/board`);
  await settle(page);
  await page.locator("body").press("g");
  await page.locator("body").press("y");
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await page.goto(`${W}/settings?section=keyboard`);
  await settle(page);
  await page.getByRole("button", { name: "Put back the usual keys for Reports" }).click();
  await expect(page.getByRole("button", { name: "Put back the usual keys for Reports" })).toHaveCount(0);
});

test("high contrast turns on from Appearance or from macOS, and passes the stricter contrast check", async ({ page }) => {
  await page.goto(`${W}/settings?section=appearance`);
  await settle(page);
  await page.getByRole("radiogroup", { name: "Contrast" }).getByRole("radio", { name: "High", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-contrast", "high");
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: theme, exact: true }).click();
    await page.waitForTimeout(400);
    const results = await new AxeBuilder({ page }).withRules(["color-contrast", "color-contrast-enhanced"]).analyze();
    expect(results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical").map((violation) => `${theme} ${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 4).join(" | ")}`)).toEqual([]);
  }
  await page.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Auto", exact: true }).click();
  await page.getByRole("radiogroup", { name: "Contrast" }).getByRole("radio", { name: "Auto", exact: true }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-contrast", "high");
  // macOS "Increase contrast" turns it on by itself.
  await page.emulateMedia({ contrast: "more" });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-contrast", "high");
});

test("the daily digest is off until turned on, then shows once a day", async ({ page }) => {
  // Record notifications instead of showing them.
  await page.addInitScript(() => {
    const shown: { title: string; body?: string }[] = [];
    (window as unknown as { shown: typeof shown }).shown = shown;
    class Fake {
      static permission = "granted";
      static requestPermission = async () => "granted";
      constructor(title: string, options?: { body?: string }) {
        shown.push({ title, body: options?.body });
      }
    }
    (window as unknown as { Notification: unknown }).Notification = Fake;
  });
  await page.goto(`${W}/settings?section=you`);
  await settle(page);
  const toggle = page.getByRole("switch", { name: "Send me a daily digest" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText(/Today it would say|Nothing to report today/)).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.getByRole("combobox", { name: "Digest time" }).selectOption("0");
  // Pretend yesterday's went out, so today's is due now.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("hermione.digest") ?? "{}");
    localStorage.setItem("hermione.digest", JSON.stringify({ ...saved, lastSent: "2000-01-01" }));
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shown: unknown[] }).shown.length), { timeout: 15_000 }).toBe(1);
  const note = await page.evaluate(() => (window as unknown as { shown: { title: string; body: string }[] }).shown[0]!);
  expect(note.title).toContain("your day");
  // Not again the same day.
  await page.reload();
  await page.waitForTimeout(6_500);
  expect(await page.evaluate(() => (window as unknown as { shown: unknown[] }).shown.length)).toBe(0);
  await page.goto(`${W}/settings?section=you`);
  await settle(page);
  await page.getByRole("switch", { name: "Send me a daily digest" }).click();
  await expect(page.getByRole("switch", { name: "Send me a daily digest" })).toHaveAttribute("aria-checked", "false");
});

test("French (Canada) translates the frame, survives a reload, and switches back", async ({ page }) => {
  await page.goto(`${W}/settings?section=appearance`);
  await settle(page);
  await page.getByRole("radiogroup", { name: "Language" }).getByRole("radio", { name: "Français", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr-CA");
  const nav = page.getByRole("navigation", { name: "Espace de travail" });
  await expect(nav.getByRole("link", { name: "Tableau" })).toBeVisible();
  await page.reload();
  await settle(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr-CA");
  await expect(page.getByRole("navigation", { name: "Espace de travail" }).getByRole("link", { name: "Paramètres" })).toBeVisible();
  await page.getByRole("radiogroup", { name: "Langue" }).getByRole("radio", { name: "English", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Board" })).toBeVisible();
  await page.getByRole("radiogroup", { name: "Language" }).getByRole("radio", { name: "Auto", exact: true }).click();
});

test("reduced motion stops movement, and the largest text still fits a narrow window", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${W}/board`);
  await settle(page);
  const moving = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("body *")]
      .map((element) => getComputedStyle(element))
      .filter((style) => parseFloat(style.transitionDuration) > 0.01 || (style.animationName !== "none" && parseFloat(style.animationDuration) > 0.01)).length,
  );
  expect(moving).toBe(0);
  await page.emulateMedia({ reducedMotion: null });
  await page.goto(`${W}/settings?section=appearance`);
  await settle(page);
  await page.getByRole("radiogroup", { name: "Text size" }).getByRole("radio", { name: "Larger", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-text", "larger");
  await page.setViewportSize({ width: 820, height: 900 });
  for (const path of ["", "/issues", "/pages/getting-started", "/settings"]) {
    await page.goto(`${W}${path}`);
    await settle(page);
    const { overflow, wide } = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const wide = [...document.querySelectorAll<HTMLElement>("body *")]
        .filter((element) => element.getBoundingClientRect().right > width + 1 && element.getBoundingClientRect().width > 0)
        .slice(-3)
        .map((element) => `${element.tagName.toLowerCase()}.${[...element.classList].join(".")} “${(element.textContent ?? "").trim().slice(0, 30)}”`);
      return { overflow: document.documentElement.scrollWidth - width, wide };
    });
    expect(overflow, `${path || "home"} scrolls sideways at the largest text: ${wide.join(", ")}`).toBeLessThanOrEqual(1);
  }
  await page.goto(`${W}/settings?section=appearance`);
  await settle(page);
  await page.getByRole("radiogroup", { name: "Text size" }).getByRole("radio", { name: "Normal", exact: true }).click();
});

test("speed budgets: the app opens, and a status change answers, quickly", async ({ page }) => {
  const start = Date.now();
  await page.goto(`${W}/issues`);
  await expect(page.locator('[data-menu="issue"]').first()).toBeVisible();
  const opened = Date.now() - start;
  // Generous for CI; a dev server compiles on first visit.
  expect(opened, `the issue list took ${opened} ms to show`).toBeLessThan(process.env.CI ? 20_000 : 10_000);
  const nav = await page.evaluate(() => {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return entry ? entry.domContentLoadedEventEnd : 0;
  });
  expect(nav).toBeLessThan(process.env.CI ? 15_000 : 8_000);
  // Changing an issue's status from its menu answers at once (optimistic), long before the save returns.
  // The server-rendered list shows before React wires up its menu, so keep right-clicking until it opens.
  await settle(page);
  await expect(async () => {
    await page.locator('[data-menu="issue"]').first().click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Status" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole("menuitem", { name: "Status" }).click();
  const menu = page.getByRole("menu");
  const before = Date.now();
  await menu.getByRole("menuitem").nth(2).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  expect(Date.now() - before, "the menu closed and the issue moved").toBeLessThan(1_500);
});

test("off a Mac, shortcuts are shown with Ctrl", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "Win32" });
    Object.defineProperty(navigator, "userAgentData", { get: () => ({ platform: "Windows" }) });
  });
  await page.goto(`${W}/board`);
  await settle(page);
  await expect(page.locator(".search-trigger kbd")).toHaveText("Ctrl+K");
  await expect(page.getByRole("button", { name: "Ask Hermione" })).toHaveAttribute("aria-keyshortcuts", "Control+J");
  await expect(page.locator(".assistant-launch kbd")).toHaveText("Ctrl+J");
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toContainText("Ctrl");
  await expect(dialog).not.toContainText("⌘");
  // Ctrl+K opens search, as ⌘K does on a Mac.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Search and commands" })).toBeVisible();
});

test("a Spotlight result opens its issue or page, and nothing else", async ({ page }) => {
  await page.goto(`${W}/board`);
  await settle(page);
  await page.evaluate(() => (window as unknown as { hermione: { run(command: string): void } }).hermione.run("open:/w/hermione/settings"));
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/board$/);
  await page.evaluate(() => (window as unknown as { hermione: { run(command: string): void } }).hermione.run("open:/w/hermione/issues/HER-2"));
  await expect(page).toHaveURL(/\/issues\/HER-2$/);
  await page.evaluate(() => (window as unknown as { hermione: { run(command: string): void } }).hermione.run("open:/w/hermione/pages/getting-started"));
  await expect(page.getByRole("heading", { level: 1, name: "Getting started" })).toBeVisible();
});

test("the assistant creates an issue from a sentence, and Undo removes it", async ({ page }) => {
  await page.goto(W);
  await settle(page);
  await page.keyboard.press("ControlOrMeta+j");
  await page.getByLabel("Message the assistant").fill("create a bug: export button does nothing, high priority, for @noah");
  await page.keyboard.press("Enter");
  await expect(page.locator(".bubble.bot").last()).toContainText("Export button does nothing");
  await page.getByRole("button", { name: /^Undo this/ }).click();
  await expect(page.locator(".bubble.bot").last()).toContainText("Undone");
});

test("many changes show as a plan first; unticked steps are left out, and the issue page marks the assistant's change", async ({ page }) => {
  await page.goto(W);
  await settle(page);
  await page.keyboard.press("ControlOrMeta+j");
  const steps = [1, 2, 3, 4, 5, 6].map((n) => `make HER-${n} low priority`).join("; ");
  await page.getByLabel("Message the assistant").fill(steps);
  await page.keyboard.press("Enter");
  await expect(page.locator(".assistant-plan li")).toHaveCount(6);
  await page.locator(".assistant-plan li", { hasText: "HER-6" }).getByRole("checkbox").uncheck();
  await page.getByRole("button", { name: "Apply 5 of 6" }).click();
  await expect(page.locator(".bubble.bot").last()).toContainText("HER-5");
  await page.goto(`${W}/issues/HER-1`);
  await expect(page.locator(".meta .ai-mark").first()).toHaveAttribute("title", /Set by the assistant: “make HER-1 low priority/);
  await page.goto(`${W}/settings?section=assistant`);
  await expect(page.locator(".recent-actions-list li").first()).toContainText("make HER-1 low priority");
});

test("quick capture from ⌘K lands in Triage with its shorthand, and A accepts it", async ({ page }) => {
  // Capture, open, triage and search the backlog: several page loads, so more than the default minute.
  test.setTimeout(120_000);
  await page.goto(`${W}/triage`);
  await settle(page);
  await page.getByLabel(/Capture into Triage/).check();
  await expect(page.getByLabel(/Capture into Triage/)).toBeChecked();
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("+Fix the flaky login test p1 #ci tomorrow");
  await page.getByRole("option", { name: /Create “Fix the flaky login test/ }).click();
  // Wait for it to be saved before leaving the page.
  await expect(page.getByText(/HER-\d+ created/)).toBeVisible();
  await page.waitForURL(/\/issues\/HER-\d+/);
  await settle(page);
  await page.goto(`${W}/triage`);
  const row = page.locator(".triage-list li", { hasText: "Fix the flaky login test" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("ci");
  await row.hover();
  await page.keyboard.press("a");
  await expect(page.locator(".triage-list li", { hasText: "Fix the flaky login test" })).toHaveCount(0);
  // The backlog is the panel under the board now.
  await page.goto(`${W}/board`);
  await expect(
    page.locator(".backlog-row").filter({ hasText: "Fix the flaky login test" }),
  ).toBeVisible();
});

test("a new issue can start from a template and warns about similar issues", async ({ page }) => {
  await page.goto(`${W}/issues/new`);
  await settle(page);
  await page.getByRole("radio", { name: "Bug" }).click();
  await expect(page.locator("textarea[name=description]")).toHaveValue(/Steps to reproduce/);
  await page.getByLabel("Summary").fill("Kanban board for the active sprint columns");
  await expect(page.locator(".similar")).toContainText("HER-");
});

test("a recurring issue due today is made when the project opens, once", async ({ page }) => {
  await page.goto(`${W}/settings?section=recurring`);
  await settle(page);
  await page.getByLabel("Recurring issue summary").fill("Water the office plants");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".settings-list li", { hasText: "Water the office plants" })).toContainText("Every week");
  await page.goto(`${W}/issues`);
  await expect(page.getByRole("link", { name: "Water the office plants" })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("link", { name: "Water the office plants" })).toHaveCount(1);
});

test("a screenshot pasted into a comment is attached and shown inline", async ({ page }) => {
  await page.goto(`${W}/issues/HER-2`);
  await settle(page);
  const box = page.getByRole("textbox", { name: "Add a comment" });
  await box.click();
  await box.evaluate((element) => {
    // A 1×1 PNG, as a screenshot on the clipboard would be.
    const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "image.png", { type: "image/png" }));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(box).toHaveValue(/!\[Screenshot [^\]]+\]\(attachment:[A-Za-z0-9-]+\)/);
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.locator(".pasted-image img").last()).toBeVisible();
  await expect(page.locator(".pasted-image img").last()).toHaveJSProperty("naturalWidth", 1);
});

test("the filter language narrows the list, and a minus leaves things out", async ({ page }) => {
  await page.goto(`${W}/issues`);
  await settle(page);
  const rows = page.locator("tbody tr");
  const all = await rows.count();
  const box = page.getByLabel("Filter by text or key");
  await box.click();
  await page.locator(".filter-chips").getByRole("button", { name: "type:bug" }).click();
  await expect(box).toHaveValue(/type:bug/);
  await box.fill("type:epic");
  await expect.poll(() => rows.count()).toBeLessThan(all);
  const epics = await rows.count();
  await box.fill("-type:epic");
  await expect.poll(() => rows.count()).toBe(all - epics);
  await box.fill("colour:red");
  await expect(page.locator(".filter-problem")).toContainText("isn't a filter");
});

test("the issue list groups by status with a count per group", async ({ page }) => {
  await page.goto(`${W}/issues?group=status`);
  await settle(page);
  const groups = page.locator("tbody tr.group-row");
  expect(await groups.count()).toBeGreaterThan(1);
  const counted = await groups.locator(".count").allTextContents();
  expect(counted.reduce((sum, n) => sum + Number(n), 0)).toBe(await page.locator("tbody tr:not(.group-row)").count());
});

test("a new project starts from the personal template, and an empty list offers examples", async ({ page }) => {
  await page.goto("/new");
  await page.getByLabel("Project name").fill("Home stuff");
  await page.locator("label.template-option", { hasText: "Personal" }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL("**/w/home-stuff");
  await page.goto("/w/home-stuff/issues");
  await expect(page.getByRole("link", { name: "Renew passport" })).toBeVisible();

  await page.goto("/new");
  await page.getByLabel("Project name").fill("Empty one");
  await page.locator("label.template-option", { hasText: "Blank" }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL("**/w/empty-one");
  await page.goto("/w/empty-one/issues");
  await settle(page);
  await page.getByRole("button", { name: "Add example issues" }).click();
  await expect(page.getByRole("link", { name: /Sign-in fails on Safari/ })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Add example issues" })).toBeVisible();
});

test("the three tips show once after setup", async ({ page }) => {
  await page.goto(W);
  await page.evaluate(() => localStorage.setItem("hermione-tour", "pending"));
  await page.reload();
  await expect(page.getByText("Tip 1 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Got it" }).click();
  await page.reload();
  await settle(page);
  await expect(page.getByText(/Tip \d of 3/)).toHaveCount(0);
});
