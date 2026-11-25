import "server-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Issue, Page } from "@hermione/domain";

// Changes to the sample workspace, saved as JSON files on this machine.
// Each saved issue or page is a full copy that replaces the sample item with the same id,
// or is added if no sample item has that id.
export type PageVersion = { title: string; body: string; authorId: string; savedAt: string };
type LocalWorkspace = {
  issues?: Record<string, Issue>;
  pages?: Record<string, Page>;
  // Earlier versions of each page, oldest first.
  pageVersions?: Record<string, PageVersion[]>;
};
type LocalStore = Record<string, LocalWorkspace>;

// The desktop app sets HERMIONE_HOME to its own data folder. `pnpm dev` keeps using the repo.
const dir = process.env.HERMIONE_HOME
  ? path.resolve(process.env.HERMIONE_HOME)
  : path.join(process.cwd(), ".hermione");
const storeFile = path.join(dir, "workspace.json");
// Written by the first version of board saving: { [slug]: { [issueId]: statusId } }.
const legacyMovesFile = path.join(dir, "board-moves.json");

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error(`Could not read ${file}; ignoring it.`, error);
    }
    return null;
  }
}

async function readStore(): Promise<LocalStore> {
  const parsed = await readJson(storeFile);
  return parsed && typeof parsed === "object" ? (parsed as LocalStore) : {};
}

export type LocalChanges = {
  issues: Record<string, Issue>;
  pages: Record<string, Page>;
  legacyMoves: Record<string, string>;
};

export async function readLocalChanges(slug: string): Promise<LocalChanges> {
  const [store, legacy] = await Promise.all([readStore(), readJson(legacyMovesFile)]);
  const legacyMoves =
    legacy && typeof legacy === "object" ? ((legacy as Record<string, Record<string, string>>)[slug] ?? {}) : {};
  return { issues: store[slug]?.issues ?? {}, pages: store[slug]?.pages ?? {}, legacyMoves };
}

export async function readPageVersions(slug: string, pageId: string): Promise<PageVersion[]> {
  return (await readStore())[slug]?.pageVersions?.[pageId] ?? [];
}

// Writes run one after another so two quick saves can't overwrite each other.
let queue: Promise<void> = Promise.resolve();

function update(slug: string, change: (workspace: LocalWorkspace) => LocalWorkspace): Promise<void> {
  const run = queue.then(async () => {
    const store = await readStore();
    store[slug] = change(store[slug] ?? {});
    await mkdir(dir, { recursive: true });
    const temp = `${storeFile}.tmp`;
    await writeFile(temp, JSON.stringify(store, null, 2));
    await rename(temp, storeFile);
  });
  queue = run.catch(() => {});
  return run;
}

export function saveIssue(slug: string, issue: Issue): Promise<void> {
  return update(slug, (workspace) => ({ ...workspace, issues: { ...workspace.issues, [issue.id]: issue } }));
}

// Saves a page. When `previous` is given, it is kept in the page's history.
export function savePage(slug: string, page: Page, previous: Page | null): Promise<void> {
  return update(slug, (workspace) => {
    const versions = workspace.pageVersions ?? {};
    const history = versions[page.id] ?? [];
    return {
      ...workspace,
      pages: { ...workspace.pages, [page.id]: page },
      pageVersions: previous
        ? {
            ...versions,
            [page.id]: [
              ...history,
              { title: previous.title, body: previous.body, authorId: previous.authorId, savedAt: previous.updatedAt },
            ],
          }
        : versions,
    };
  });
}
