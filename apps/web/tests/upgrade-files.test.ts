// The upgrade fixtures (packages/core/fixtures/upgrade) as real folders on disk:
// reading them through the file store changes no byte, and the first save
// keeps the old file in backups/.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createLibrary } from "@hermione/core";
import { FileStore } from "../lib/file-store";

const fixtures = path.join(import.meta.dirname, "..", "..", "..", "packages", "core", "fixtures", "upgrade");

function files(root: string) {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const file = path.join(dir, entry);
      if (statSync(file).isDirectory()) walk(file);
      else out[path.relative(root, file)] = readFileSync(file).toString("base64");
    }
  };
  walk(root);
  return out;
}

for (const label of readdirSync(fixtures).filter((name) => statSync(path.join(fixtures, name)).isDirectory())) {
  test(`${label}: the file store reads it without touching a byte`, async () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), "hermione-upgrade-")), label);
    cpSync(path.join(fixtures, label), dir, { recursive: true });
    const before = files(dir);
    const library = createLibrary(new FileStore(dir));
    const data = await library.exportStore();
    assert.ok(Object.keys(data.workspaces).includes("hermione"));
    for (const item of await library.listWorkspaces()) assert.ok(await library.readWorkspace(item.slug));
    await library.listBackups();
    await library.undoDepthFor("hermione");
    assert.deepEqual(files(dir), before);

    await library.rememberOpened((await library.lastOpenedWorkspace()) ?? "hermione");
    const after = files(dir);
    assert.equal(JSON.parse(readFileSync(path.join(dir, "workspace.json"), "utf8")).version, 3);
    const old = before["workspace.json"];
    const version = old ? (JSON.parse(Buffer.from(old, "base64").toString()).version ?? 1) : null;
    if (version !== null && version < 3) {
      const kept = Object.keys(after).find((name) => name.startsWith(path.join("backups", `workspace-v${version}-`)));
      assert.ok(kept, Object.keys(after).join(", "));
      assert.equal(after[kept], old);
    }
    for (const [name, content] of Object.entries(before)) if (name !== "workspace.json") assert.equal(after[name], content, name);
  });
}
