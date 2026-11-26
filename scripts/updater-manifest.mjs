#!/usr/bin/env node
// Build latest.json for the in-app updater from the signed build outputs.
//   node scripts/updater-manifest.mjs <artifacts-folder> <version> > latest.json
// It looks for Hermione.app.tar.gz(.sig) (Mac) and *-setup.exe(.sig) (Windows).
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const [folder, rawVersion] = process.argv.slice(2);
if (!folder || !rawVersion) {
  console.error("Usage: node scripts/updater-manifest.mjs <artifacts-folder> <version>");
  process.exit(1);
}
const version = rawVersion.replace(/^v/, "");
const base = `https://github.com/ansarbuilds/Hermione/releases/download/v${version}`;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = walk(folder);
const platforms = {};
const add = (platform, test) => {
  const file = files.find((item) => test(path.basename(item)) && files.includes(`${item}.sig`));
  if (!file) return;
  platforms[platform] = {
    signature: readFileSync(`${file}.sig`, "utf8").trim(),
    // GitHub replaces spaces in asset names with dots.
    url: `${base}/${path.basename(file).replace(/ /g, ".")}`,
  };
};
add("darwin-aarch64", (name) => name.endsWith(".app.tar.gz"));
add("windows-x86_64", (name) => name.endsWith("-setup.exe"));

if (!Object.keys(platforms).length) {
  console.error("No signed updater files found. Was the build made with TAURI_SIGNING_PRIVATE_KEY?");
  process.exit(1);
}
process.stdout.write(
  `${JSON.stringify({ version, notes: `See https://github.com/ansarbuilds/Hermione/releases/tag/v${version}`, pub_date: new Date().toISOString(), platforms }, null, 2)}\n`,
);
