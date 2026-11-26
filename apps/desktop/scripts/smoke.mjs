// Smoke test for the built desktop app: start it on a copy of an old (v2)
// data folder and wait for the page to ask the Rust store for its data. The
// store opens on the page's first call and takes the folder's .lock then, so
// the lock proves the window loaded the bundled page and the page reached
// Rust. The app must then keep running with nothing in its error log, and
// leave the folder as it was (opening never writes; the first save upgrades,
// which packages/core/src/upgrade.test.ts covers).
//
//   HERMIONE_SKIP_LLAMA=1 pnpm --filter @hermione/desktop exec tauri build --no-bundle
//   node apps/desktop/scripts/smoke.mjs [path to the app's binary]
//
// HERMIONE_DATA_DIR points the app at the copy; your own data is not touched.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const target = path.join(here, "..", "src-tauri", "target");
// Only a binary from this checkout: a build from before HERMIONE_DATA_DIR
// existed would open your own data folder instead of the copy.
const candidates = [
  process.argv[2],
  path.join(target, "release", "hermione-desktop"),
  path.join(target, "release", "hermione-desktop.exe"),
].filter(Boolean);
const binary = candidates.find((file) => existsSync(file));
if (!binary) {
  console.error(`No built app found. Looked in:\n  ${candidates.join("\n  ")}`);
  process.exit(1);
}

const fixture = path.join(here, "..", "..", "..", "packages", "core", "fixtures", "upgrade", "v2-last");
const data = path.join(mkdtempSync(path.join(tmpdir(), "hermione-smoke-")), "data");
cpSync(fixture, data, { recursive: true });
const file = path.join(data, "workspace.json");
const before = readFileSync(file, "utf8");

console.log(`Starting ${binary}`);
const app = spawn(binary, [], { env: { ...process.env, HERMIONE_DATA_DIR: data }, stdio: "inherit" });
let exited = null;
app.on("exit", (code) => (exited = code ?? "signal"));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let result = "the page never reached the store (no .lock after 60 s)";
const deadline = Date.now() + 60_000;
while (Date.now() < deadline && exited === null) {
  if (existsSync(path.join(data, ".lock"))) {
    // Give the page time to render and finish its reads.
    await wait(5_000);
    const log = path.join(data, "logs", "hermione.log");
    const errors = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((line) => /\berror\b/i.test(line)) : [];
    if (exited !== null) result = `the app quit (${exited})`;
    else if (errors.length) result = `errors in the log:\n  ${errors.join("\n  ")}`;
    else if (readFileSync(file, "utf8") !== before) result = "opening the app changed workspace.json";
    else result = "ok";
    break;
  }
  await wait(250);
}
if (exited !== null && result.startsWith("the page")) result = `the app quit early (${exited})`;
app.kill();
if (result === "ok") {
  console.log("Smoke test passed: the app started, its page read an old data folder through Rust, and nothing went wrong.");
  rmSync(path.dirname(data), { recursive: true, force: true });
} else {
  console.error(`Smoke test failed: ${result}. The data folder is kept at ${data}`);
  process.exit(1);
}
