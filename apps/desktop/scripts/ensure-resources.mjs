import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const resources = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src-tauri/resources");
mkdirSync(path.join(resources, "server"), { recursive: true });
mkdirSync(path.join(resources, "llama"), { recursive: true });
if (!existsSync(path.join(resources, "llama", ".keep"))) writeFileSync(path.join(resources, "llama", ".keep"), "");
for (const name of ["node", "node.exe"]) {
  const file = path.join(resources, name);
  if (!existsSync(file)) writeFileSync(file, "");
}
