import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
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
cpSync(standalone, serverDir, { recursive: true });

const appDir = existsSync(path.join(serverDir, "apps/web/server.js"))
  ? path.join(serverDir, "apps/web")
  : serverDir;
cpSync(path.join(web, ".next/static"), path.join(appDir, ".next/static"), { recursive: true });
const publicDir = path.join(web, "public");
if (existsSync(publicDir)) cpSync(publicDir, path.join(appDir, "public"), { recursive: true });

const nodeName = process.platform === "win32" ? "node.exe" : "node";
const nodeDest = path.join(resources, nodeName);
cpSync(process.execPath, nodeDest);
if (process.platform !== "win32") chmodSync(nodeDest, 0o755);
console.log(`Staged the desktop server at ${appDir}`);
