import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { commitComment, commitUrl, hookBlock, keysIn, newHook, pushComment, withBlock, withoutBlock } from "./hermione-git.mjs";

const SCRIPT = fileURLToPath(new URL("./hermione-git.mjs", import.meta.url));

test("issue keys and fixes in commit messages", () => {
  assert.deepEqual(keysIn("AB-31: add the hook, fixes AB-12 and AB-13; see her-4 and XY-9", ["AB", "HER"]), { keys: ["AB-31", "AB-12", "AB-13", "HER-4"], fixes: ["AB-12", "AB-13"] });
  assert.deepEqual(keysIn("Closes: AB-2, AB-3", ["AB"]).fixes, ["AB-2", "AB-3"]);
  assert.deepEqual(keysIn("the prefix fixes nothing; AB-5", ["AB"]).fixes, []);
  assert.deepEqual(keysIn("MAB-5 and AB-5x are not keys", ["AB"]).keys, []);
  assert.deepEqual(keysIn("ab-007", ["AB"]).keys, ["AB-7"]);
});

test("links to commits", () => {
  assert.equal(commitUrl("git@github.com:o/r.git", "abc"), "https://github.com/o/r/commit/abc");
  assert.equal(commitUrl("https://user@github.com/o/r", "abc"), "https://github.com/o/r/commit/abc");
  assert.equal(commitUrl("ssh://git@gitlab.com/g/r.git", "abc"), "https://gitlab.com/g/r/-/commit/abc");
  assert.equal(commitUrl("/tmp/repo.git", "abc"), null);
});

test("comment text", () => {
  assert.equal(commitComment({ sha: "0123456789", message: "AB-1: add login\n\nmore" }, "main", ""), "Committed `0123456` on `main`: AB-1: add login");
  const many = Array.from({ length: 22 }, (_, index) => ({ sha: `${index}`.padStart(10, "0"), message: `change ${index}` }));
  const text = pushComment(many, "origin/main", "git@github.com:o/r.git");
  assert.match(text, /^Pushed 22 commits to `origin\/main`:/);
  assert.match(text, /and 2 more$/);
});

test("hooks: added to an existing one, and removed again without touching it", () => {
  const theirs = "#!/bin/sh\necho mine\n";
  const added = withBlock(theirs, hookBlock("/n", "/s", "pre-push"));
  assert.ok(added.startsWith("#!/bin/sh\n# >>> hermione"));
  assert.equal(withBlock(added, hookBlock("/n", "/s", "pre-push")), added);
  assert.equal(withoutBlock(added), theirs);
  assert.equal(withoutBlock(newHook("/n", "/s", "post-commit")), null);
});

// End to end: a stand-in for the desktop app's socket, a real repository and remote.
const dir = mkdtempSync(path.join(os.tmpdir(), "hgit-"));
const seen = [];
const issues = new Set(["AB-1", "AB-2"]);
const app = net.createServer((socket) => {
  readline.createInterface({ input: socket }).on("line", (line) => {
    const body = JSON.parse(line);
    seen.push(body);
    let answer = { text: "ok" };
    if (body.op === "projects") answer = { projects: [{ slug: "ansar-s-board", name: "Ansar's Board", key: "AB" }] };
    if (body.op === "call" && body.tool === "issue_details" && !issues.has(body.args.key)) answer = { text: `There's no ${body.args.key}.`, error: true };
    socket.write(`${JSON.stringify(answer)}\n`);
  });
});

const env = {
  ...process.env,
  HERMIONE_BRIDGE_SOCKET: path.join(dir, "bridge.sock"),
  HERMIONE_GIT_HOME: path.join(dir, "config"),
  HERMIONE_GIT_SCRIPT: SCRIPT,
  HERMIONE_NO_LAUNCH: "1",
  HERMIONE_NO_NOTIFY: "1",
  GIT_CONFIG_GLOBAL: path.join(dir, "gitconfig"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
const work = path.join(dir, "work");
const run = (command, args, cwd = work) => execFileSync(command, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const git = (...args) => run("git", args);
const calls = (tool) => seen.filter((body) => body.op === "call" && body.tool === tool);
const settle = async (check) => {
  for (let waited = 0; waited < 15_000; waited += 100) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

before(async () => {
  await new Promise((resolve) => app.listen(env.HERMIONE_BRIDGE_SOCKET, resolve));
  writeFileSync(env.GIT_CONFIG_GLOBAL, "[init]\n\tdefaultBranch = main\n");
  run("git", ["init", "-q", "--bare", path.join(dir, "remote.git")], dir);
  mkdirSync(work);
  git("init", "-q");
  git("remote", "add", "origin", path.join(dir, "remote.git"));
  run(process.execPath, [SCRIPT, "install"]);
});

after(() => {
  if (app.listening) app.close();
  rmSync(dir, { recursive: true, force: true });
});

test("install adds both hooks and a git alias, in the global config only", () => {
  const global = readFileSync(env.GIT_CONFIG_GLOBAL, "utf8");
  assert.match(global, /hooksPath = .*git-hooks/);
  assert.match(global, /hermione = !/);
  for (const hook of ["post-commit", "pre-push"]) assert.match(readFileSync(path.join(env.HERMIONE_GIT_HOME, "git-hooks", hook), "utf8"), /# >>> hermione/);
});

test("a commit naming an issue comments on it", async () => {
  writeFileSync(path.join(work, "a.txt"), "a");
  git("add", ".");
  git("commit", "-q", "-m", "AB-1: add a");
  await settle(() => calls("comment").length === 1);
  const [comment] = calls("comment");
  assert.equal(comment.args.key, "AB-1");
  assert.match(comment.args.text, /^Committed `[0-9a-f]{7}` on `main`: AB-1: add a$/);
  assert.equal(comment.client, "Git");
});

test("pushing comments once per issue and moves fixed ones to Done", async () => {
  writeFileSync(path.join(work, "b.txt"), "b");
  git("add", ".");
  git("commit", "-q", "-m", "Fixes AB-2: add b");
  await settle(() => calls("comment").length === 2);
  git("push", "-q", "origin", "main");
  await settle(() => calls("update_issues").length === 1 && calls("comment").length === 4);
  const pushed = calls("comment").slice(2);
  assert.deepEqual(pushed.map((body) => body.args.key).sort(), ["AB-1", "AB-2"]);
  assert.ok(pushed.every((body) => /^Pushed 1 commit to `origin\/main`:/.test(body.args.text)));
  assert.deepEqual(calls("update_issues")[0].args, { keys: ["AB-2"], status: "Done" });
});

test("a push that's refused says nothing", async () => {
  const other = path.join(dir, "other");
  run("git", ["clone", "-q", path.join(dir, "remote.git"), other], dir);
  writeFileSync(path.join(other, "c.txt"), "c");
  run("git", ["add", "."], other);
  run("git", ["-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "elsewhere"], other);
  run("git", ["-c", "core.hooksPath=/dev/null", "push", "-q", "origin", "main"], other);
  writeFileSync(path.join(work, "d.txt"), "d");
  git("add", ".");
  git("commit", "-q", "-m", "AB-1: add d");
  await settle(() => calls("comment").length === 5);
  const before = seen.length;
  assert.throws(() => git("push", "-q", "origin", "main"));
  await new Promise((resolve) => setTimeout(resolve, 2500));
  assert.equal(calls("comment").length, 5);
  assert.ok(seen.slice(before).every((body) => body.tool !== "comment"));
});

test("a commit naming an issue that doesn't exist only notifies", async () => {
  writeFileSync(path.join(work, "e.txt"), "e");
  git("add", ".");
  git("commit", "-q", "-m", "AB-99: add e");
  await settle(() => readLog().includes("AB-99 not found"));
  assert.match(readLog(), /AB-99 not found/);
  assert.equal(calls("comment").filter((body) => body.args.key === "AB-99").length, 0);
});

test("amending doesn't comment twice", async () => {
  const count = calls("comment").length;
  git("commit", "-q", "--amend", "-m", "AB-1: add e, amended");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(calls("comment").length, count);
});

test("while Hermione is closed, commits wait and are noted later", async () => {
  await new Promise((resolve) => app.close(resolve));
  writeFileSync(path.join(work, "f.txt"), "f");
  git("add", ".");
  git("commit", "-q", "-m", "AB-2: add f while Hermione is closed");
  const outbox = path.join(env.HERMIONE_GIT_HOME, "git-outbox.json");
  await settle(() => existsSync(outbox));
  assert.equal(JSON.parse(readFileSync(outbox, "utf8")).length, 1);
  await new Promise((resolve) => app.listen(env.HERMIONE_BRIDGE_SOCKET, resolve));
  // Asynchronously, so the stand-in app in this process can answer.
  await promisify(execFile)(process.execPath, [SCRIPT, "retry"], { cwd: work, env });
  assert.ok(calls("comment").some((body) => body.args.key === "AB-2" && /while Hermione is closed/.test(body.args.text)));
  assert.ok(!existsSync(outbox));
});

test("uninstall leaves nothing of ours behind", () => {
  run(process.execPath, [SCRIPT, "uninstall"]);
  const global = readFileSync(env.GIT_CONFIG_GLOBAL, "utf8");
  assert.doesNotMatch(global, /hooksPath|hermione/);
});

function readLog() {
  try {
    return readFileSync(path.join(env.HERMIONE_GIT_HOME, "git.log"), "utf8");
  } catch {
    return "";
  }
}
