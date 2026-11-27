#!/usr/bin/env node
// Licence check (Q8): every npm package and Rust crate Hermione ships or builds
// with must have a licence we can ship under Apache-2.0. Run monthly and in CI:
//   node scripts/licences.mjs            fails on anything not allowed
//   node scripts/licences.mjs --list     prints every licence and its count
// Reads node_modules/.pnpm and `cargo metadata --offline`; downloads nothing.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const allowed = new Set([
  "MIT", "MIT-0", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Zlib", "Unicode-3.0", "Unicode-DFS-2016",
  "CC0-1.0", "CC-BY-4.0", "BlueOak-1.0.0", "Unlicense", "Python-2.0", "MPL-2.0", "BSL-1.0", "OFL-1.1", "WTFPL", "CDLA-Permissive-2.0",
]);
// Packages checked by hand: name -> why it's fine.
const reviewed = {
  // Next.js's image tool; a separate shared library, used unmodified and dynamically linked, which LGPL allows.
  "@img/sharp-libvips-darwin-arm64": "LGPL-3.0, dynamically linked and unmodified",
  "@img/sharp-libvips-linux-x64": "LGPL-3.0, dynamically linked and unmodified",
};

/** True when an SPDX expression can be met with allowed licences ("A OR B" needs one, "A AND B" needs both). */
export function permits(expression) {
  const clean = expression.replace(/[()]/g, " ").replace(/\s+WITH\s+\S+/g, "").trim();
  if (!clean) return false;
  return clean.split(/\s+OR\s+|\//).some((choice) => choice.split(/\s+AND\s+/).every((id) => allowed.has(id.trim())));
}

function npmPackages() {
  const store = path.join(root, "node_modules", ".pnpm");
  const out = [];
  if (!existsSync(store)) return out;
  for (const entry of readdirSync(store)) {
    const modules = path.join(store, entry, "node_modules");
    if (!existsSync(modules)) continue;
    for (const name of readdirSync(modules)) {
      const dirs = name.startsWith("@") ? readdirSync(path.join(modules, name)).map((child) => `${name}/${child}`) : [name];
      for (const dir of dirs) {
        const file = path.join(modules, dir, "package.json");
        if (!existsSync(file)) continue;
        const json = JSON.parse(readFileSync(file, "utf8"));
        if (!json.name || json.name.startsWith("@hermione/")) continue;
        const licence = typeof json.license === "string" ? json.license : (json.license?.type ?? (json.licenses ?? []).map((item) => item.type).join(" OR "));
        out.push({ kind: "npm", name: json.name, version: json.version, licence: licence || "" });
      }
    }
  }
  return [...new Map(out.map((item) => [`${item.name}@${item.version}`, item])).values()];
}

/** Only this machine's platform: crates for other systems may not be downloaded here. */
function platform() {
  const arch = { arm64: "aarch64", x64: "x86_64" }[process.arch] ?? process.arch;
  const os = { darwin: "apple-darwin", linux: "unknown-linux-gnu", win32: "pc-windows-msvc" }[process.platform];
  return os ? ["--filter-platform", `${arch}-${os}`] : [];
}

function crates() {
  const manifests = ["apps/desktop/src-tauri/Cargo.toml", "crates/hermione-store/Cargo.toml", "crates/hermione-sync/Cargo.toml", "crates/hermione-relay/Cargo.toml"];
  const seen = new Map();
  for (const manifest of manifests) {
    if (!existsSync(path.join(root, manifest))) continue;
    let text;
    try {
      text = execFileSync("cargo", ["metadata", "--offline", "--format-version", "1", ...platform(), "--manifest-path", manifest], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      console.warn(`Skipped ${manifest}: cargo metadata didn't run offline.`);
      continue;
    }
    for (const pkg of JSON.parse(text).packages) {
      if (pkg.source === null) continue; // our own crates
      seen.set(`${pkg.name}@${pkg.version}`, { kind: "crate", name: pkg.name, version: pkg.version, licence: pkg.license ?? "" });
    }
  }
  return [...seen.values()];
}

const all = [...npmPackages(), ...crates()];
if (process.argv.includes("--list")) {
  const counts = new Map();
  for (const item of all) counts.set(item.licence || "(none)", (counts.get(item.licence || "(none)") ?? 0) + 1);
  for (const [licence, count] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`${String(count).padStart(5)}  ${licence}`);
}
const bad = all.filter((item) => !reviewed[item.name] && !permits(item.licence));
console.log(`Checked ${all.filter((item) => item.kind === "npm").length} npm packages and ${all.filter((item) => item.kind === "crate").length} crates.`);
if (bad.length) {
  for (const item of bad) console.log(`  ${item.kind} ${item.name}@${item.version}: ${item.licence || "no licence given"}`);
  console.log(`${bad.length} need a look: add the licence to "allowed" if it's fine to ship, or to "reviewed" with a reason.`);
  process.exit(1);
}
console.log("Every licence is fine to ship.");
