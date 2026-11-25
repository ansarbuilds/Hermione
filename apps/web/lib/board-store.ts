import "server-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

// Board moves for the sample workspace, saved as a JSON file on this machine.
// Shape: { [workspaceSlug]: { [issueId]: statusId } }
type BoardMoves = Record<string, Record<string, string>>;

const storeFile = path.join(process.cwd(), ".hermione", "board-moves.json");

async function readAll(): Promise<BoardMoves> {
  try {
    const parsed: unknown = JSON.parse(await readFile(storeFile, "utf8"));
    return parsed && typeof parsed === "object" ? (parsed as BoardMoves) : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    console.error(`Could not read ${storeFile}; ignoring saved moves.`, error);
    return {};
  }
}

export async function readBoardMoves(slug: string): Promise<Record<string, string>> {
  return (await readAll())[slug] ?? {};
}

// Moves are applied one after another so two quick drops can't overwrite each other.
let queue: Promise<void> = Promise.resolve();

export function saveBoardMove(slug: string, issueId: string, statusId: string): Promise<void> {
  const run = queue.then(async () => {
    const all = await readAll();
    all[slug] = { ...all[slug], [issueId]: statusId };
    await mkdir(path.dirname(storeFile), { recursive: true });
    const temp = `${storeFile}.tmp`;
    await writeFile(temp, JSON.stringify(all, null, 2));
    await rename(temp, storeFile);
  });
  queue = run.catch(() => {});
  return run;
}
