import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, realpathSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Runs before every desktop build: puts llama.cpp's llama-server (Hermione AI)
// into src-tauri/resources/llama. The app itself is apps/app, built next.

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const resources = path.join(desktop, "src-tauri/resources");

stageLlama();

// Hermione AI runs llama.cpp's llama-server. Bundle the official release so
// nobody needs Homebrew. Set HERMIONE_SKIP_LLAMA=1 to build without it.
function stageLlama() {
  const target = path.join(resources, "llama");
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  if (process.env.HERMIONE_SKIP_LLAMA === "1" || process.platform !== "darwin") {
    writeFileSync(path.join(target, ".keep"), "");
    console.log("Skipping the bundled llama.cpp runtime.");
    return;
  }
  const { repo, tag } = JSON.parse(readFileSync(path.join(desktop, "scripts/llama.json"), "utf8"));
  const api = `https://api.github.com/repos/${repo}/releases/${tag === "latest" ? "latest" : `tags/${tag}`}`;
  const cache = path.join(desktop, ".cache/llama");
  mkdirSync(cache, { recursive: true });
  const releaseFile = path.join(cache, `release-${tag}.json`);
  if (tag === "latest" || !existsSync(releaseFile)) {
    // Shared CI machines hit GitHub's anonymous rate limit (403), so send a token when there is one.
    // curl reads the header from stdin, which keeps the token out of the process list.
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    const args = ["-fsSL", "-H", "Accept: application/vnd.github+json", ...(token ? ["-H", "@-"] : []), "-o", releaseFile, api];
    const result = spawnSync("curl", args, { stdio: [token ? "pipe" : "inherit", "inherit", "inherit"], input: token ? `Authorization: Bearer ${token}\n` : undefined });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  const release = JSON.parse(readFileSync(releaseFile, "utf8"));
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const asset = release.assets?.find((item) => new RegExp(`bin-macos-${arch}\\.(zip|tar\\.gz)$`).test(item.name));
  if (!asset) {
    console.error(`No macOS ${arch} build in llama.cpp ${release.tag_name}.`);
    process.exit(1);
  }
  const zip = path.join(cache, asset.name);
  const unpacked = path.join(cache, asset.name.replace(/\.(zip|tar\.gz)$/, ""));
  if (!existsSync(zip)) {
    console.log(`Fetching llama.cpp ${release.tag_name} (${asset.name})…`);
    run("curl", ["-fsSLo", zip, asset.browser_download_url]);
  }
  // GitHub publishes a SHA-256 for every release asset.
  const expected = asset.digest?.replace(/^sha256:/, "");
  const actual = createHash("sha256").update(readFileSync(zip)).digest("hex");
  if (expected && expected !== actual) {
    rmSync(zip, { force: true });
    console.error(`Checksum mismatch for ${asset.name}. Refusing to bundle it.`);
    process.exit(1);
  }
  if (!expected) console.warn(`No published checksum for ${asset.name}; bundling it unverified.`);
  rmSync(unpacked, { recursive: true, force: true });
  mkdirSync(unpacked, { recursive: true });
  // llama.cpp published .zip archives until late 2026, .tar.gz since.
  if (zip.endsWith(".zip")) run("unzip", ["-q", "-o", zip, "-d", unpacked]);
  else run("tar", ["-xzf", zip, "-C", unpacked]);
  const server = findFile(unpacked, "llama-server");
  if (!server) {
    console.error("The llama.cpp release has no llama-server.");
    process.exit(1);
  }
  const bin = path.dirname(server);
  // The server and only the libraries it loads (walked with otool), each under
  // the one name it is linked by; skip the other tools' libraries and the
  // extra symlinked names, which would otherwise triple the bundle.
  const wanted = new Set(["llama-server"]);
  const queue = ["llama-server"];
  while (queue.length) {
    const name = queue.pop();
    const out = spawnSync("otool", ["-L", path.join(bin, name)], { encoding: "utf8" }).stdout ?? "";
    for (const match of out.matchAll(/@rpath\/(\S+\.dylib)/g)) {
      if (!wanted.has(match[1])) wanted.add(match[1]), queue.push(match[1]);
    }
  }
  for (const name of readdirSync(bin)) if (name.endsWith(".metal")) wanted.add(name);
  for (const name of wanted) copyFileSync(realpathSync(path.join(bin, name)), path.join(target, name));
  for (const name of readdirSync(target)) {
    const file = path.join(target, name);
    if (name === "llama-server") chmodSync(file, 0o755);
    if (name === "llama-server" || name.endsWith(".dylib")) assertBundleable(file), sign(file);
  }
  writeFileSync(path.join(target, "VERSION"), `${release.tag_name}\n`);
  console.log(`Bundled llama.cpp ${release.tag_name} (${(dirSize(target) / 1e6).toFixed(1)} MB)`);
}

function findFile(dir, name) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFile(full, name);
      if (found) return found;
    } else if (entry.name === name) return full;
  }
  return null;
}

function dirSize(dir) {
  return readdirSync(dir).reduce((sum, name) => sum + statSync(path.join(dir, name)).size, 0);
}

// Every library must come from macOS itself or sit next to the binary.
function assertBundleable(binary) {
  const libs = spawnSync("otool", ["-L", binary], { encoding: "utf8" }).stdout ?? "";
  const foreign = libs
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(" ")[0])
    .filter((lib) => lib && !/^(\/System\/|\/usr\/lib\/|@rpath\/|@loader_path\/|@executable_path\/)/.test(lib));
  if (foreign.length) {
    console.error(`${binary} needs libraries outside the app:\n  ${foreign.join("\n  ")}`);
    process.exit(1);
  }
}

function sign(file) {
  const identity = process.env.APPLE_SIGNING_IDENTITY;
  run("codesign", identity ? ["--force", "--options", "runtime", "--timestamp", "--sign", identity, file] : ["--force", "--sign", "-", file]);
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { stdio: "inherit", cwd });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
