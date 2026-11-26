// Writes the assistant's tool catalog to ml/tools.json for the training kit.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { openAiTools, tools } from "../lib/assistant/tools";

const out = path.resolve(import.meta.dirname, "../../../ml/tools.json");
writeFileSync(out, JSON.stringify({ tools: openAiTools(), kinds: Object.fromEntries(tools.map((tool) => [tool.name, tool.kind])) }, null, 2));
console.log(`Wrote ${tools.length} tools to ${out}`);
