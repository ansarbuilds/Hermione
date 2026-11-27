import type { AssistantLogEntry } from "../library";
import { openAiTools } from "./tools";

/**
 * Your own training data (D14): requests the assistant got right, from the
 * action log, in the format ml/train.py reads (the same as
 * ml/generate_dataset.py writes). Only entries kept with "learn" on carry what
 * the model saw; ones you undid, or where a step failed, are left out.
 */
export function usableForTraining(entry: AssistantLogEntry): boolean {
  return Boolean(entry.context) && !entry.undone && entry.calls.length > 0 && entry.results.every((result) => result.ok);
}

export function trainingRows(entries: AssistantLogEntry[]): string {
  const tools = openAiTools();
  return entries
    .filter(usableForTraining)
    .map((entry) =>
      JSON.stringify({
        messages: [
          { role: "system", content: entry.context },
          ...(entry.history ?? []).slice(-8),
          { role: "user", content: entry.request },
          { role: "assistant", content: "", tool_calls: entry.calls.map((call) => ({ type: "function", function: { name: call.tool, arguments: call.args } })) },
        ],
        tools,
        meta: { generator: "your_log", source: entry.source, at: entry.at },
      }),
    )
    .map((line) => `${line}\n`)
    .join("");
}
