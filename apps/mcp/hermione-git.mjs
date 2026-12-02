#!/usr/bin/env node
// Hermione for git: comments on Hermione issues when you commit and push,
// from any editor or terminal (docs/guide/git.md).
//
// `install` adds two small hooks to git's global hooks folder (keeping any
// hooks already there), so every repository on this Mac uses them:
//
//   post-commit  a commit that mentions AB-12 adds a comment to AB-12
//   pre-push     once the push has gone through, each issue mentioned gets one
//                comment listing the pushed commits; "fixes AB-12" also moves
//                it to Done
//
// A commit naming an issue that doesn't exist, or a commit in a linked
// repository that names none, shows a notification instead, so you can add
// the issue. Nothing is ever created on its own.
//
// The hooks hand the work to a background process and return at once, so git
// is never slowed down, and a failure here never fails a commit or a push.
// Everything goes to the Hermione app on this Mac over the same socket as the
// MCP server; nothing leaves the machine.
//
// No dependencies: Node 18 or later is enough.

import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { socketPath } from "./hermione-mcp.mjs";

const BUNDLE = "com.ansarbuilds.hermione";
const SCRIPT = fileURLToPath(import.meta.url);
const HOME = os.homedir();
const CONFIG = process.env.HERMIONE_GIT_HOME || path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, ".config"), "hermione");
const STATE = path.join(CONFIG, "git-state.json");
const LOG = path.join(CONFIG, "git.log");
const OUTBOX = path.join(CONFIG, "git-outbox.json");
const MARK_START = "# >>> hermione: comments on Hermione issues (`git hermione uninstall` removes this)";
const MARK_END = "# <<< hermione";
const CREATED = "# Created by Hermione (`git hermione uninstall` removes it).";
const MAX_LISTED = 20;

// ---------------------------------------------------------------- pure parts

/**
 * Issue keys in a commit message whose prefix is one of `prefixes`. A key
 * right after "fixes", "closes" or "resolves" (any tense, "fix AB-1, AB-2"
 * too) is also returned in `fixes`.
 */
export function keysIn(message, prefixes) {
  const known = new Set([...prefixes].map((prefix) => prefix.toUpperCase()));
  const keys = [];
  const fixes = [];
  const pattern = /(?<![A-Za-z0-9-])([A-Za-z][A-Za-z0-9]{0,9})-(\d+)(?![A-Za-z0-9])/g;
  for (const match of String(message).matchAll(pattern)) {
    const prefix = match[1].toUpperCase();
    if (!known.has(prefix)) continue;
    const key = `${prefix}-${Number(match[2])}`;
    if (!keys.includes(key)) keys.push(key);
    const before = message.slice(Math.max(0, match.index - 40), match.index);
    if (/\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\b[\s:]*(?:[A-Za-z][A-Za-z0-9]{0,9}-\d+[\s,&]*(?:and\s+)?)*$/i.test(before) && !fixes.includes(key)) fixes.push(key);
  }
  return { keys, fixes };
}

/** A link to a commit on GitHub, GitLab or Bitbucket, or null for other hosts. */
export function commitUrl(remoteUrl, sha) {
  const url = String(remoteUrl ?? "").trim();
  const match = url.match(/^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/]+@)([^/:]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/);
  if (!match) return null;
  const [, host, repo] = match;
  if (/(^|\.)github\.com$/.test(host)) return `https://github.com/${repo}/commit/${sha}`;
  if (/(^|\.)gitlab\.com$/.test(host)) return `https://gitlab.com/${repo}/-/commit/${sha}`;
  if (/(^|\.)bitbucket\.org$/.test(host)) return `https://bitbucket.org/${repo}/commits/${sha}`;
  return null;
}

const short = (sha) => sha.slice(0, 7);
const subjectOf = (message) => String(message).split("\n")[0].trim();
const code = (text) => `\`${String(text).replace(/`/g, "'")}\``;
const shaLink = (commit, remoteUrl) => {
  const url = commitUrl(remoteUrl, commit.sha);
  return url ? `[${code(short(commit.sha))}](${url})` : code(short(commit.sha));
};

/** The comment a commit leaves on each issue it mentions. */
export function commitComment(commit, branch, remoteUrl) {
  return `Committed ${shaLink(commit, remoteUrl)}${branch ? ` on ${code(branch)}` : ""}: ${subjectOf(commit.message)}`;
}

/** The comment a push leaves on an issue: one line per pushed commit that mentions it. */
export function pushComment(commits, target, remoteUrl) {
  const shown = commits.slice(0, MAX_LISTED);
  const lines = shown.map((commit) => `- ${shaLink(commit, remoteUrl)} ${subjectOf(commit.message)}`);
  if (commits.length > shown.length) lines.push(`- and ${commits.length - shown.length} more`);
  const count = commits.length === 1 ? "1 commit" : `${commits.length} commits`;
  return `Pushed ${count} to ${code(target)}:\n${lines.join("\n")}`;
}

/** Shell lines that run Hermione for a hook, then the rest of the hook with its input intact. */
export function hookBlock(node, script, hook) {
  const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
  const run = `${quote(node)} ${quote(script)} ${hook} "$@" >/dev/null 2>&1`;
  // pre-push reads the pushed refs from its input, and so does the rest of the hook, so keep a copy.
  const body =
    hook === "pre-push"
      ? [
          'if [ -z "$HERMIONE_HOOK_RAN" ]; then',
          '  HERMIONE_HOOK_INPUT="$(cat)"',
          `  printf '%s\\n' "$HERMIONE_HOOK_INPUT" | ${run}`,
          `  printf '%s\\n' "$HERMIONE_HOOK_INPUT" | HERMIONE_HOOK_RAN=1 "$0" "$@"`,
          "  exit $?",
          "fi",
        ]
      : [`${run} </dev/null || true`];
  return [MARK_START, ...body, MARK_END].join("\n");
}

/** A hook file of our own, for when there isn't one: run ours, then the repository's own hook. */
export function newHook(node, script, hook) {
  return [
    "#!/bin/sh",
    CREATED,
    hookBlock(node, script, hook),
    'HOOKS="$(git rev-parse --git-common-dir 2>/dev/null)/hooks"',
    `if [ -x "$HOOKS/${hook}" ]; then exec "$HOOKS/${hook}" "$@"; fi`,
    "exit 0",
    "",
  ].join("\n");
}

/** `text` with our block put in after the first line (the shebang), or left alone if it's there. */
export function withBlock(text, block) {
  if (text.includes(MARK_START)) return text;
  const lines = text.split("\n");
  const head = lines[0]?.startsWith("#!") ? [lines.shift()] : ["#!/bin/sh"];
  return [...head, block, ...lines].join("\n");
}

/** `text` without our block, or null when the whole file was ours. */
export function withoutBlock(text) {
  if (text.includes(CREATED)) return null;
  const start = text.indexOf(MARK_START);
  const end = text.indexOf(MARK_END);
  if (start < 0 || end < start) return text;
  return text.slice(0, start) + text.slice(end + MARK_END.length + 1);
}

// ---------------------------------------------------------------- the app

const SOCKET = socketPath();

function send(body, timeout = 30_000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(SOCKET);
    let buffer = "";
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("Hermione didn't answer in time."));
    }, timeout);
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(`${JSON.stringify({ ...body, client: "Git" })}\n`));
    socket.on("data", (chunk) => {
      buffer += chunk;
      const end = buffer.indexOf("\n");
      if (end < 0) return;
      clearTimeout(timer);
      socket.end();
      try {
        resolve(JSON.parse(buffer.slice(0, end)));
      } catch {
        reject(new Error("Hermione's answer wasn't readable."));
      }
    });
    socket.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/** Ask the app, opening it in the background first if it isn't running. */
async function ask(body) {
  try {
    return await send(body);
  } catch (error) {
    if (!["ENOENT", "ECONNREFUSED"].includes(error.code) || process.env.HERMIONE_NO_LAUNCH) throw error;
  }
  if (process.platform !== "darwin") throw new Error("Hermione isn't running.");
  spawn("open", ["-g", "-b", BUNDLE], { stdio: "ignore", detached: true }).unref();
  for (let waited = 0; waited < 30_000; waited += 500) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      return await send(body);
    } catch {
      // Still starting.
    }
  }
  throw new Error("Hermione didn't open.");
}

async function projects() {
  const answer = await ask({ op: "projects" });
  return answer.projects ?? [];
}

const call = (project, tool, args) => ask({ op: "call", project, tool, args });

// ---------------------------------------------------------------- git and the Mac

function git(args, cwd = process.cwd()) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function gitOr(args, fallback, cwd) {
  try {
    return git(args, cwd);
  } catch {
    return fallback;
  }
}

function commitsBetween(range, cwd) {
  const out = gitOr(["log", "--format=%H%x1f%B%x1e", ...range], "", cwd);
  return out
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [sha, ...rest] = entry.split("\x1f");
      return { sha: sha.trim(), message: rest.join("\x1f").trim() };
    })
    .reverse();
}

function log(line) {
  try {
    mkdirSync(CONFIG, { recursive: true });
    if (existsSync(LOG) && statSync(LOG).size > 512 * 1024) renameSync(LOG, `${LOG}.1`);
    appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Logging is a convenience.
  }
}

function notify(title, message) {
  log(`notify: ${title}: ${message}`);
  if (process.env.HERMIONE_NO_NOTIFY) return;
  try {
    if (process.platform === "darwin") {
      const quote = (text) => `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
      execFileSync("osascript", ["-e", `display notification ${quote(message)} with title "Hermione" subtitle ${quote(title)}`], { stdio: "ignore", timeout: 5000 });
    } else if (process.platform === "linux") {
      execFileSync("notify-send", ["Hermione", `${title}\n${message}`], { stdio: "ignore", timeout: 5000 });
    }
  } catch {
    // A missing notifier shouldn't matter.
  }
}

function readState() {
  try {
    return JSON.parse(readFileSync(STATE, "utf8"));
  } catch {
    return { done: {}, told: {} };
  }
}

function writeState(state) {
  const keep = (record, limit) => Object.fromEntries(Object.entries(record).sort((a, b) => b[1] - a[1]).slice(0, limit));
  try {
    mkdirSync(CONFIG, { recursive: true });
    const next = { done: keep(state.done ?? {}, 5000), told: keep(state.told ?? {}, 500) };
    writeFileSync(`${STATE}.tmp`, JSON.stringify(next));
    renameSync(`${STATE}.tmp`, STATE);
  } catch {
    // Worst case a comment repeats.
  }
}

// ---------------------------------------------------------------- the work

function repoInfo(cwd) {
  const top = gitOr(["rev-parse", "--show-toplevel"], cwd, cwd);
  return {
    top,
    name: path.basename(top),
    linked: gitOr(["config", "--get", "hermione.project"], "", cwd),
    ignored: gitOr(["config", "--bool", "--get", "hermione.ignore"], "", cwd) === "true",
  };
}

/** Which project each key belongs to, and whether the issue exists. */
async function lookUp(keys, byPrefix) {
  const found = new Map();
  for (const key of keys) {
    const project = byPrefix.get(key.split("-")[0]);
    const answer = await call(project.slug, "issue_details", { key });
    found.set(key, { project, exists: !answer.error });
  }
  return found;
}

function tellAboutRepo(repo, commits, state) {
  if (repo.ignored) return;
  if (repo.linked) {
    const what = commits.length === 1 ? `"${subjectOf(commits[0].message)}"` : `${commits.length} commits`;
    notify(`${repo.name}: no Hermione issue`, `${what} names no issue in ${repo.linked}. Add one in Hermione, and put its key (like ${repo.linked}-12) in the message next time.`);
    return;
  }
  const told = `repo:${repo.top}`;
  if (state.told[told]) return;
  state.told[told] = Date.now();
  notify(`${repo.name} isn't linked to Hermione`, `Run "git hermione link" in it to get reminders when a commit names no issue, or "git hermione ignore" to stop this.`);
}

/** Whether a commit that just happened is one to note: not an amend, rebase or cherry-pick. */
function worthNoting(cwd) {
  const action = gitOr(["reflog", "-1", "--format=%gs"], "", cwd);
  if (/^commit \(amend\)|^rebase|^cherry-pick/.test(action)) return false;
  const gitDir = gitOr(["rev-parse", "--git-dir"], ".git", cwd);
  return !existsSync(path.resolve(cwd, gitDir, "rebase-merge")) && !existsSync(path.resolve(cwd, gitDir, "rebase-apply"));
}

async function afterCommit(cwd, sha, branch) {
  const repo = repoInfo(cwd);
  if (repo.ignored) return;
  const [commit] = commitsBetween(["-1", sha], cwd);
  if (!commit) return;
  const remote = gitOr(["config", "--get", `branch.${branch}.remote`], "origin", cwd);
  const remoteUrl = gitOr(["remote", "get-url", remote], "", cwd);
  const list = await projects();
  const byPrefix = new Map(list.map((project) => [project.key.toUpperCase(), project]));
  const { keys } = keysIn(commit.message, byPrefix.keys());
  const state = readState();
  if (!keys.length) {
    tellAboutRepo(repo, [commit], state);
    return writeState(state);
  }
  const found = await lookUp(keys, byPrefix);
  const missing = [];
  for (const key of keys) {
    const { project, exists } = found.get(key);
    if (!exists) {
      missing.push(key);
      continue;
    }
    const id = `commit:${commit.sha}:${key}`;
    if (state.done[id]) continue;
    const answer = await call(project.slug, "comment", { key, text: commitComment(commit, branch, remoteUrl) });
    if (answer.error) log(`comment on ${key} failed: ${answer.text}`);
    else state.done[id] = Date.now();
  }
  writeState(state);
  if (missing.length) notify(`${repo.name}: ${missing.join(", ")} not found`, `"${subjectOf(commit.message)}" names ${missing.join(" and ")}, which isn't in Hermione. Add it there.`);
}

/** Wait until git has finished the push and see which branches really arrived. */
async function arrived(updates, remote, cwd) {
  const named = gitOr(["remote"], "", cwd).split("\n").includes(remote);
  const pid = Number(process.env.HERMIONE_GIT_PID);
  // Without git's process to watch, give the push two minutes to land.
  const deadline = Date.now() + (pid ? 10 * 60_000 : 2 * 60_000);
  const pending = new Set(updates.map((_, index) => index));
  const landed = new Set();
  if (!named) {
    // Pushing to a URL leaves no tracking branch to check; trust it once git is done.
    await new Promise((resolve) => setTimeout(resolve, 5000));
    return updates;
  }
  while (pending.size && Date.now() < deadline) {
    for (const index of [...pending]) {
      const update = updates[index];
      const branch = update.remoteRef.replace(/^refs\/heads\//, "");
      const now = gitOr(["rev-parse", "-q", "--verify", `refs/remotes/${remote}/${branch}`], "", cwd);
      if (now === update.localSha) {
        landed.add(index);
        pending.delete(index);
      }
    }
    if (!pending.size) break;
    // git updates the tracking branch the moment the remote accepts; a refused push never does.
    if (pid && !gitIsRunning(pid)) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      for (const index of [...pending]) {
        const update = updates[index];
        const branch = update.remoteRef.replace(/^refs\/heads\//, "");
        if (gitOr(["rev-parse", "-q", "--verify", `refs/remotes/${remote}/${branch}`], "", cwd) === update.localSha) landed.add(index);
      }
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return updates.filter((_, index) => landed.has(index));
}

function gitIsRunning(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * The branches a push sends, each with the commits it adds. Worked out before
 * the push goes, while the remote's branches still say what it already has.
 */
export function pushedUpdates(input, remote, cwd) {
  const zero = /^0+$/;
  const named = gitOr(["remote"], "", cwd).split("\n").includes(remote);
  return input
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length === 4)
    .map(([localRef, localSha, remoteRef, remoteSha]) => ({ localRef, localSha, remoteRef, remoteSha }))
    .filter((update) => !zero.test(update.localSha) && update.localSha !== update.remoteSha && update.remoteRef.startsWith("refs/heads/"))
    .map((update) => {
      const range = zero.test(update.remoteSha)
        ? [update.localSha, "--not", ...(named ? [`--remotes=${remote}`] : []), "--max-count=200"]
        : [`${update.remoteSha}..${update.localSha}`, "--max-count=200"];
      return { ...update, commits: commitsBetween(range, cwd) };
    });
}

async function afterPush(job) {
  const { cwd, remote, remoteUrl, updates } = job;
  const repo = repoInfo(cwd);
  if (repo.ignored || !updates.length) return;
  // A job retried from the outbox already knows what landed.
  const landed = job.landed ?? (await arrived(updates, remote, cwd));
  if (!landed.length) return log(`push from ${repo.top} didn't land; nothing to say`);
  job.landed = landed;
  const list = await projects();
  const byPrefix = new Map(list.map((project) => [project.key.toUpperCase(), project]));
  const state = readState();
  const nameless = [];
  const missing = new Set();
  for (const update of landed) {
    const commits = update.commits;
    const target = `${named(remote, remoteUrl)}/${update.remoteRef.replace(/^refs\/heads\//, "")}`;
    const byKey = new Map();
    const fixes = new Set();
    for (const commit of commits) {
      const found = keysIn(commit.message, byPrefix.keys());
      if (!found.keys.length) nameless.push(commit);
      for (const key of found.keys) byKey.set(key, [...(byKey.get(key) ?? []), commit]);
      for (const key of found.fixes) fixes.add(key);
    }
    const looked = await lookUp([...byKey.keys()], byPrefix);
    for (const [key, keyed] of byKey) {
      const { project, exists } = looked.get(key);
      if (!exists) {
        missing.add(key);
        continue;
      }
      const fresh = keyed.filter((commit) => !state.done[`push:${commit.sha}:${key}`]);
      if (fresh.length) {
        const answer = await call(project.slug, "comment", { key, text: pushComment(fresh, target, remoteUrl) });
        if (answer.error) log(`comment on ${key} failed: ${answer.text}`);
        else for (const commit of fresh) state.done[`push:${commit.sha}:${key}`] = Date.now();
      }
      if (fixes.has(key) && !state.done[`fixed:${key}:${update.localSha}`]) {
        const answer = await call(project.slug, "update_issues", { keys: [key], status: "Done" });
        if (answer.error) log(`moving ${key} to Done failed: ${answer.text}`);
        else state.done[`fixed:${key}:${update.localSha}`] = Date.now();
      }
    }
  }
  if (nameless.length) tellAboutRepo(repo, nameless, state);
  writeState(state);
  if (missing.size) notify(`${repo.name}: ${[...missing].join(", ")} not found`, `Pushed commits name ${[...missing].join(" and ")}, which isn't in Hermione. Add it there.`);
}

const named = (remote, remoteUrl) => (remote && remote !== remoteUrl ? remote : "remote");

/** Run `job` in a process of its own, so git carries on at once. */
function inBackground(job, extra = {}) {
  const child = spawn(process.execPath, [SCRIPT, "work"], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    env: { ...process.env, ...extra, HERMIONE_GIT_JOB: JSON.stringify(job) },
  });
  child.unref();
}

/** The git process behind this hook: our parent shell's parent, or further up. */
function gitPid() {
  let pid = process.ppid;
  for (let hops = 0; pid > 1 && hops < 6; hops++) {
    try {
      const [ppid, ...command] = execFileSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], { encoding: "utf8" }).trim().split(/\s+/);
      if (/(^|\/)git(\.exe)?$/.test(command.join(" "))) return pid;
      pid = Number(ppid);
    } catch {
      return 0;
    }
  }
  return 0;
}

/** Do one job. When Hermione can't be reached, keep it in the outbox for next time. */
async function runJob(job) {
  try {
    if (job.kind === "commit") await afterCommit(job.cwd, job.sha, job.branch);
    if (job.kind === "push") await afterPush(job);
    return true;
  } catch (error) {
    log(`${job.kind} in ${job.cwd}: ${error.message}`);
    if (/ENOENT|ECONNREFUSED|EPIPE|in time|didn't open|isn't running/.test(`${error.message} ${error.code ?? ""}`)) {
      const waiting = readOutbox();
      if (waiting.length < 500) writeOutbox([...waiting, { ...job, at: Date.now() }]);
      if (waiting.length === 0) notify("Hermione isn't answering", "Your commits are saved and will be noted on their issues the next time you commit or push. Is Hermione open?");
    }
    return false;
  }
}

function readOutbox() {
  try {
    return JSON.parse(readFileSync(OUTBOX, "utf8"));
  } catch {
    return [];
  }
}

function writeOutbox(jobs) {
  try {
    mkdirSync(CONFIG, { recursive: true });
    if (!jobs.length) return existsSync(OUTBOX) && unlinkSync(OUTBOX);
    writeFileSync(`${OUTBOX}.tmp`, JSON.stringify(jobs));
    renameSync(`${OUTBOX}.tmp`, OUTBOX);
  } catch {
    // Nothing more to do.
  }
}

/** Retry what waited, oldest first; anything still unreachable stays, and a week-old job is dropped. */
async function flushOutbox() {
  const waiting = readOutbox();
  if (!waiting.length) return;
  writeOutbox([]);
  const week = Date.now() - 7 * 24 * 3600_000;
  for (const job of waiting.filter((item) => item.at > week)) await runJob(job);
}

// ---------------------------------------------------------------- setup

function hooksFolder() {
  const current = gitOr(["config", "--global", "--get", "core.hooksPath"], "", HOME);
  if (current) return current.replace(/^~(?=\/|$)/, HOME);
  return path.join(CONFIG, "git-hooks");
}

/** Where the hooks should run this script from: the copy inside the app when there is one. */
function installedScript() {
  const inApp = "/Applications/Hermione.app/Contents/Resources/mcp/hermione-git.mjs";
  return process.env.HERMIONE_GIT_SCRIPT || (existsSync(inApp) ? inApp : SCRIPT);
}

/**
 * The node on PATH (e.g. /opt/homebrew/bin/node) rather than the versioned
 * file it points to, so the hooks keep working after Node is updated.
 */
export function stableNode(pathEnv = process.env.PATH ?? "", fallback = process.execPath) {
  for (const folder of pathEnv.split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(folder, process.platform === "win32" ? "node.exe" : "node");
    if (existsSync(candidate)) return candidate;
  }
  return fallback;
}

function install() {
  const folder = hooksFolder();
  const node = process.env.HERMIONE_NODE || stableNode();
  const script = installedScript();
  mkdirSync(folder, { recursive: true });
  if (!gitOr(["config", "--global", "--get", "core.hooksPath"], "", HOME)) git(["config", "--global", "core.hooksPath", folder], HOME);
  for (const hook of ["post-commit", "pre-push"]) {
    const file = path.join(folder, hook);
    const block = hookBlock(node, script, hook);
    if (existsSync(file)) {
      const text = readFileSync(file, "utf8");
      const cleaned = withoutBlock(text);
      writeFileSync(file, cleaned === null ? newHook(node, script, hook) : withBlock(cleaned, block));
    } else {
      writeFileSync(file, newHook(node, script, hook));
    }
    chmodSync(file, 0o755);
  }
  const alias = `!'${node.replace(/'/g, `'\\''`)}' '${script.replace(/'/g, `'\\''`)}'`;
  git(["config", "--global", "alias.hermione", alias], HOME);
  console.log(`Installed in ${folder} (post-commit and pre-push).`);
  console.log("Every repository on this Mac now comments on Hermione issues named in commit messages.");
  console.log('In a repository, "git hermione link" turns on reminders for commits that name no issue.');
}

function uninstall() {
  const folder = hooksFolder();
  for (const hook of ["post-commit", "pre-push"]) {
    const file = path.join(folder, hook);
    if (!existsSync(file)) continue;
    const left = withoutBlock(readFileSync(file, "utf8"));
    if (left === null) unlinkSync(file);
    else writeFileSync(file, left);
  }
  if (path.resolve(folder) === path.resolve(CONFIG, "git-hooks")) gitOr(["config", "--global", "--unset", "core.hooksPath"], "", HOME);
  gitOr(["config", "--global", "--unset", "alias.hermione"], "", HOME);
  console.log("Removed. Your own hooks are as they were.");
}

async function link(wanted) {
  const list = await projects();
  const pick = wanted
    ? list.find((project) => [project.key, project.slug, project.name].some((value) => value.toLowerCase() === wanted.toLowerCase()))
    : list.length === 1
      ? list[0]
      : null;
  if (!pick) {
    console.log(wanted ? `No project called "${wanted}".` : "Which project? Say one of:");
    for (const project of list) console.log(`  git hermione link ${project.key}    (${project.name})`);
    process.exitCode = 1;
    return;
  }
  git(["config", "hermione.project", pick.key]);
  gitOr(["config", "--unset", "hermione.ignore"], "");
  console.log(`Linked to ${pick.name} (${pick.key}). A commit that names no ${pick.key} issue now gets a reminder.`);
}

async function status() {
  const folder = hooksFolder();
  const installed = ["post-commit", "pre-push"].filter((hook) => existsSync(path.join(folder, hook)) && readFileSync(path.join(folder, hook), "utf8").includes(MARK_START));
  console.log(installed.length === 2 ? `Hooks: on, in ${folder}` : `Hooks: off. Run "git hermione install".`);
  const local = gitOr(["config", "--local", "--get", "core.hooksPath"], "", process.cwd());
  if (local) console.log(`This repository uses its own hooks folder (${local}), so Hermione's don't run here.`);
  const repo = repoInfo(process.cwd());
  console.log(repo.ignored ? `${repo.name}: ignored` : repo.linked ? `${repo.name}: linked to ${repo.linked}` : `${repo.name}: not linked (issue keys in messages still get comments)`);
  const waiting = readOutbox().length;
  if (waiting) console.log(`${waiting} commit${waiting === 1 ? "" : "s"} or push${waiting === 1 ? "" : "es"} waiting for Hermione ("git hermione retry").`);
  try {
    const list = await projects();
    console.log(`Hermione: running, projects ${list.map((project) => project.key).join(", ")}`);
  } catch (error) {
    console.log(`Hermione: ${error.message}`);
  }
}

const HELP = `git hermione: comments on Hermione issues when you commit and push.

  git hermione install     turn it on for every repository on this Mac
  git hermione link [KEY]  link this repository to a project, for reminders
  git hermione ignore      no comments or reminders for this repository
  git hermione unlink      undo link or ignore
  git hermione status      what's on, here and in Hermione
  git hermione retry       note commits that waited because Hermione was closed
  git hermione uninstall   turn it off

Put an issue key in a commit message ("AB-12: add login") and AB-12 gets a
comment when you commit and when you push. "fixes AB-12" moves it to Done
once pushed.`;

// ---------------------------------------------------------------- entry

async function main(argv) {
  const [command, ...rest] = argv;
  switch (command) {
    case "post-commit": {
      if (!worthNoting(process.cwd())) return;
      const sha = gitOr(["rev-parse", "HEAD"], "", process.cwd());
      if (sha) inBackground({ kind: "commit", cwd: process.cwd(), sha, branch: gitOr(["symbolic-ref", "--short", "-q", "HEAD"], "", process.cwd()) });
      return;
    }
    case "pre-push": {
      const input = await new Promise((resolve) => {
        let text = "";
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", (chunk) => (text += chunk));
        process.stdin.on("end", () => resolve(text));
        process.stdin.on("error", () => resolve(text));
      });
      const remote = rest[0] ?? "";
      const updates = pushedUpdates(input, remote, process.cwd());
      if (updates.length) inBackground({ kind: "push", cwd: process.cwd(), remote, remoteUrl: rest[1] ?? "", updates }, { HERMIONE_GIT_PID: String(gitPid()) });
      return;
    }
    case "work": {
      const job = JSON.parse(process.env.HERMIONE_GIT_JOB ?? "{}");
      if (await runJob(job)) await flushOutbox();
      return;
    }
    case "retry":
      await flushOutbox();
      console.log(readOutbox().length ? `${readOutbox().length} still waiting for Hermione.` : "Nothing waiting.");
      return;
    case "install":
      return install();
    case "uninstall":
      return uninstall();
    case "link":
      return link(rest[0]);
    case "unlink":
      gitOr(["config", "--unset", "hermione.project"], "");
      gitOr(["config", "--unset", "hermione.ignore"], "");
      console.log("Unlinked. Issue keys in messages still get comments.");
      return;
    case "ignore":
      git(["config", "hermione.ignore", "true"]);
      console.log("Ignored: no comments or reminders for this repository.");
      return;
    case "status":
      return status();
    default:
      console.log(HELP);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
  main(process.argv.slice(2)).catch((error) => {
    // A hook must never fail a commit or a push.
    log(`error: ${error.stack ?? error.message}`);
    if (!["post-commit", "pre-push", "work"].includes(process.argv[2])) {
      console.error(error.message);
      process.exitCode = 1;
    }
  });
}
