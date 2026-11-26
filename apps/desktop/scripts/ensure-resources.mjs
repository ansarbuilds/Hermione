import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Tauri wants every bundled folder to exist, even before the llama.cpp runtime
// is staged (scripts/stage-llama.mjs) or the app is built (apps/app/dist).
const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const llama = path.join(desktop, "src-tauri/resources/llama");
mkdirSync(llama, { recursive: true });
if (!existsSync(path.join(llama, ".keep"))) writeFileSync(path.join(llama, ".keep"), "");
const dist = path.resolve(desktop, "../app/dist");
mkdirSync(dist, { recursive: true });
if (!existsSync(path.join(dist, "index.html"))) writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>Hermione</title>");
