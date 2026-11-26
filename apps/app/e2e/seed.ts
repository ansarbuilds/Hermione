import { chromium, type FullConfig } from "@playwright/test";

// A profile already set, so tests start past the welcome screen, and nothing
// else: the sample workspace comes from the app itself.
const seed = {
  version: 3,
  revision: 0,
  workspaces: {},
  pageVersions: {},
  order: [],
  removed: [],
  lastOpened: null,
  profile: { name: "Mina Calder", handle: "mina", role: "Tester", focus: [], setupAt: "2026-01-01T00:00:00.000Z" },
};

export default async function seedState(config: FullConfig) {
  const { baseURL, channel } = config.projects[0]!.use;
  const browser = await chromium.launch({ channel });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${baseURL}/welcome`);
  await page.evaluate(async (text) => {
    // The same database and object store as packages/core/src/stores/browser.ts.
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("hermione", 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore("docs");
        open.result.createObjectStore("blobs");
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("docs", "readwrite");
      tx.objectStore("docs").put(text, "workspace");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, JSON.stringify(seed));
  await context.storageState({ path: "e2e/.state.json", indexedDB: true });
  await browser.close();
}
