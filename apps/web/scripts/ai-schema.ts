// Writes the assistant's tool catalog to ml/tools.json for the training kit.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { coreTools, openAiTools, systemIntro, systemRules, toolGroups, tools, webTools } from "@hermione/core/assistant";

const out = path.resolve(import.meta.dirname, "../../../ml/tools.json");
writeFileSync(out, JSON.stringify({ system: { ...systemIntro, rules: systemRules }, tools: openAiTools(), webTools, kinds: Object.fromEntries(tools.map((tool) => [tool.name, tool.kind])), core: coreTools, groups: toolGroups }, null, 2));
console.log(`Wrote ${tools.length} tools to ${out}`);
