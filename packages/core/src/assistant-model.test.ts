import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultAssistant } from "./library";
import { askModel, callsInText, withoutCallText } from "./assistant/model";
import type { AssistantNet } from "./assistant/net";

/** A model server that always answers with this message. */
function serverSaying(message: {
  content: string | null;
  tool_calls?: unknown[];
}): AssistantNet {
  return {
    model: async () => JSON.stringify({ choices: [{ message }] }),
    search: async () => "{}",
    page: async () => ({ contentType: "text/plain", text: "" }),
  };
}

const config = { ...defaultAssistant, provider: "local" as const };

test("tool calls written in the reply's text are still read", async () => {
  const json = await askModel(
    serverSaying({
      content:
        '<tool_call>\n{"name": "navigate", "arguments": {"to": "board"}}\n</tool_call>',
    }),
    config,
    "",
    [],
    "open the board",
  );
  assert.deepEqual(
    json.calls.map((call) => call.tool),
    ["navigate"],
  );
  assert.equal(json.reply, "");

  const xml = await askModel(
    serverSaying({
      content:
        "<tool_call>\n<function=search_issues>\n<parameter=query>\nlogin bug\n</parameter>\n<parameter=limit>\n5\n</parameter>\n</function>\n</tool_call>",
    }),
    config,
    "",
    [],
    "find the login bug",
  );
  assert.deepEqual(
    xml.calls.map((call) => call.tool),
    ["search_issues"],
  );
});

test("stray tool-call tags never reach the person", async () => {
  const answer = await askModel(
    serverSaying({ content: "</tool_call>\n\nDone.\n</tool_call>" }),
    config,
    "",
    [],
    "hi",
  );
  assert.equal(answer.reply, "Done.");
  assert.deepEqual(answer.calls, []);
});

test("calls in text: both shapes, JSON values, and junk", () => {
  assert.deepEqual(callsInText("no calls here"), []);
  assert.deepEqual(callsInText("<tool_call>not json</tool_call>"), []);
  const [call] = callsInText(
    '<tool_call><function=comment><parameter=keys>["PAY-1"]</parameter><parameter=text>ok</parameter></function></tool_call>',
  );
  assert.deepEqual(call?.function?.arguments, { keys: ["PAY-1"], text: "ok" });
  assert.equal(
    withoutCallText("<think>hmm</think>Hello <tool_call>{}</tool_call>"),
    "Hello",
  );
});
