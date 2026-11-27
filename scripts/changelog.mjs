#!/usr/bin/env node
// Writes CHANGELOG.md from the git history (H9): one section per release tag,
// newest first, listing the commits that finished a plan item, e.g. "(C44)".
//   node scripts/changelog.mjs           write CHANGELOG.md
//   node scripts/changelog.mjs --check   fail if CHANGELOG.md is out of date
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const tags = git("tag", "--sort=-creatordate").split("\n").filter((tag) => /^v\d/.test(tag));
const ranges = [["Unreleased", tags[0] ? `${tags[0]}..HEAD` : "HEAD"]];
tags.forEach((tag, i) => ranges.push([tag, tags[i + 1] ? `${tags[i + 1]}..${tag}` : tag]));

const ITEM = /\(([A-Z]\d+[a-z]?(?:,\s*[A-Z]\d+[a-z]?)*)\)\.?\s*$/;

function entries(range) {
  const log = git("log", "--no-merges", "--format=%ad%x09%s", "--date=short", range);
  return log
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [date, ...rest] = line.split("\t");
      const subject = rest.join("\t");
      const item = ITEM.exec(subject);
      if (!item) return null;
      // The first clause says what changed; the rest is detail.
      const text = subject.slice(0, item.index).trim().replace(/[:;,]$/, "");
      return { date, items: item[1], text: text.endsWith(".") ? text : `${text}.` };
    })
    .filter(Boolean);
}

let out = "# Changelog\n\nWhat each release added, newest first. Item numbers refer to [docs/plan.md](docs/plan.md).\nThis file is written by `node scripts/changelog.mjs`.\n";
for (const [name, range] of ranges) {
  const list = entries(range);
  if (!list.length) continue;
  const when = name === "Unreleased" ? "" : ` (${git("log", "-1", "--format=%ad", "--date=short", name)})`;
  out += `\n## ${name}${when}\n\n`;
  for (const entry of list) out += `- ${entry.text} _(${entry.items})_\n`;
}

const file = path.join(root, "CHANGELOG.md");
if (process.argv.includes("--check")) {
  if (!existsSync(file) || readFileSync(file, "utf8") !== out) {
    console.error("CHANGELOG.md is out of date: run node scripts/changelog.mjs");
    process.exit(1);
  }
} else {
  writeFileSync(file, out);
  console.log(`Wrote CHANGELOG.md (${out.split("\n").filter((line) => line.startsWith("- ")).length} entries).`);
}
