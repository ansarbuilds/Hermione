import "server-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Issue } from "@hermione/domain";

// Changes to the sample workspace, saved as JSON files on this machine.
// Each saved issue is a full copy that replaces the sample issue with the same id,
// or is added if no sample issue has that id.
type LocalWorkspace = { issues: Record<string, Issue> };
type LocalStore = Record<string, LocalWorkspace>;

const dir = path.join(process.cwd(), ".hermione");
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
  legacyMoves: Record<string, string>;
};

export async function readLocalChanges(slug: string): Promise<LocalChanges> {
  const [store, legacy] = await Promise.all([readStore(), readJson(legacyMovesFile)]);
  const legacyMoves =
    legacy && typeof legacy === "object" ? ((legacy as Record<string, Record<string, string>>)[slug] ?? {}) : {};
  return { issues: store[slug]?.issues ?? {}, legacyMoves };
}

// Writes run one after another so two quick saves can't overwrite each other.
let queue: Promise<void> = Promise.resolve();

export function saveIssue(slug: string, issue: Issue): Promise<void> {
  const run = queue.then(async () => {
    const store = await readStore();
    store[slug] = { issues: { ...store[slug]?.issues, [issue.id]: issue } };
    await mkdir(dir, { recursive: true });
    const temp = `${storeFile}.tmp`;
    await writeFile(temp, JSON.stringify(store, null, 2));
    await rename(temp, storeFile);
  });
  queue = run.catch(() => {});
  return run;
}
