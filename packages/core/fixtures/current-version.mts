// Writes fixtures/upgrade/v3: v2-last after one save by the current library.
import { cpSync, rmSync } from "node:fs";
import path from "node:path";
import { createLibrary } from "../src/index.ts";
import { FileStore } from "../../../apps/web/lib/file-store.ts";

const fixtures = path.join(import.meta.dirname, "upgrade");
const target = path.join(fixtures, "v3");
rmSync(target, { recursive: true, force: true });
cpSync(path.join(fixtures, "v2-last"), target, { recursive: true });
const library = createLibrary(new FileStore(target));
await library.rememberOpened("side-project");
console.log("ok");
