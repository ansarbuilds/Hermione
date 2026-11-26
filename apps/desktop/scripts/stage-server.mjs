import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(desktop, "../..");
const web = path.join(root, "apps/web");
const resources = path.join(desktop, "src-tauri/resources");
const serverDir = path.join(resources, "server");

const build = spawnSync("pnpm", ["--dir", root, "build"], { stdio: "inherit" });
if (build.status !== 0) process.exit(build.status ?? 1);

const standalone = path.join(web, ".next/standalone");
if (!existsSync(path.join(standalone, "apps/web/server.js")) && !existsSync(path.join(standalone, "server.js"))) {
  console.error("Next did not produce a standalone server.");
  process.exit(1);
}

rmSync(serverDir, { recursive: true, force: true });
mkdirSync(serverDir, { recursive: true });
// pnpm's standalone output is mostly symlinks, and the app bundler drops
// symlinks. Copy real files, then hoist the store into a flat node_modules.
cpSync(standalone, serverDir, { recursive: true, dereference: true });
hoistPnpmStore(path.join(serverDir, "node_modules"));
// Image optimisation is off, so sharp and libvips (about 19 MB) never load.
for (const name of ["sharp", "@img"]) rmSync(path.join(serverDir, "node_modules", name), { recursive: true, force: true });

const appDir = existsSync(path.join(serverDir, "apps/web/server.js"))
  ? path.join(serverDir, "apps/web")
  : serverDir;
cpSync(path.join(web, ".next/static"), path.join(appDir, ".next/static"), { recursive: true });
const publicDir = path.join(web, "public");
if (existsSync(publicDir)) cpSync(publicDir, path.join(appDir, "public"), { recursive: true });

const nodeName = process.platform === "win32" ? "node.exe" : "node";
const nodeDest = path.join(resources, nodeName);
const nodeSource = bundledNode();
assertSelfContained(nodeSource);
cpSync(nodeSource, nodeDest);
if (process.platform !== "win32") chmodSync(nodeDest, 0o755);
if (process.platform === "darwin") slimAndSign(nodeDest);
console.log(`Staged the desktop server at ${appDir}`);

// The app runs its own copy of Node. It has to be a self-contained build:
// Homebrew's node is a small launcher that loads libnode and ~20 other
// dylibs from /opt/homebrew, none of which travel inside the app.
function bundledNode() {
  if (process.env.HERMIONE_NODE) return process.env.HERMIONE_NODE;
  if (process.platform !== "darwin") return process.execPath;

  const version = process.version;
  const name = `node-${version}-darwin-${process.arch}`;
  const cache = path.join(desktop, ".cache/node");
  const binary = path.join(cache, name, "bin/node");
  if (existsSync(binary)) return binary;

  mkdirSync(cache, { recursive: true });
  const tarball = `${name}.tar.gz`;
  const base = `https://nodejs.org/dist/${version}`;
  console.log(`Fetching the official ${name} build for the app bundle…`);
  run("curl", ["-fsSLo", path.join(cache, "SHASUMS256.txt"), `${base}/SHASUMS256.txt`]);
  run("curl", ["-fsSLo", path.join(cache, tarball), `${base}/${tarball}`]);
  const sums = readFileSync(path.join(cache, "SHASUMS256.txt"), "utf8");
  const expected = sums.split("\n").find((line) => line.endsWith(`  ${tarball}`))?.split(/\s+/)[0];
  const actual = createHash("sha256").update(readFileSync(path.join(cache, tarball))).digest("hex");
  if (!expected || expected !== actual) {
    console.error(`Checksum mismatch for ${tarball}. Refusing to bundle it.`);
    process.exit(1);
  }
  run("tar", ["-xzf", tarball, `${name}/bin/node`], cache);
  return binary;
}

function assertSelfContained(binary) {
  if (process.platform !== "darwin") return;
  const libs = spawnSync("otool", ["-L", binary], { encoding: "utf8" }).stdout ?? "";
  const foreign = libs
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(" ")[0])
    .filter((lib) => lib && !lib.startsWith("/System/") && !lib.startsWith("/usr/lib/"));
  if (foreign.length > 0) {
    console.error(`${binary} needs libraries that won't be inside the app:\n  ${foreign.join("\n  ")}`);
    console.error("Point HERMIONE_NODE at a self-contained Node build, or unset it to use the official one.");
    process.exit(1);
  }
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { stdio: "inherit", cwd });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// Move every package out of node_modules/.pnpm/<id>/node_modules/ up to
// node_modules/, first one wins, so plain Node resolution finds them all.
function hoistPnpmStore(modules) {
  const store = path.join(modules, ".pnpm");
  if (!existsSync(store)) return;
  for (const entry of readdirSync(store)) {
    const inner = path.join(store, entry, "node_modules");
    if (!existsSync(inner)) continue;
    for (const name of readdirSync(inner)) {
      const names = name.startsWith("@")
        ? readdirSync(path.join(inner, name)).map((child) => `${name}/${child}`)
        : [name];
      for (const pkg of names) {
        const target = path.join(modules, pkg);
        if (existsSync(target)) continue;
        mkdirSync(path.dirname(target), { recursive: true });
        renameSync(path.join(inner, pkg), target);
      }
    }
  }
  rmSync(store, { recursive: true, force: true });
}

// Drop Node's debug symbols (about 37 MB) and sign it again. With
// APPLE_SIGNING_IDENTITY set, sign for notarization: hardened runtime plus
// the JIT entitlements V8 needs. Without it, an ad-hoc signature keeps it runnable.
function slimAndSign(binary) {
  run("strip", ["-x", binary]);
  const identity = process.env.APPLE_SIGNING_IDENTITY;
  const entitlements = path.join(desktop, "src-tauri/Entitlements.plist");
  const args = identity
    ? ["--force", "--options", "runtime", "--timestamp", "--entitlements", entitlements, "--sign", identity, binary]
    : ["--force", "--sign", "-", binary];
  run("codesign", args);
}
