import type { AssistantConfig } from "../library";
import type { AssistantNet } from "./net";
import { openAiTools, toolByName, toolsFor, type ToolCall, type ToolName } from "./tools";
import { systemPrompt } from "./prompt";
import { readPage, searchWeb, webToolNames, webTools } from "./web";

export type ChatTurn = { role: "user" | "assistant"; content: string };



type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: RawCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
type RawCall = { id?: string; type?: "function"; function?: { name?: string; arguments?: string | object } };

export type ModelAnswer = { calls: ToolCall[]; reply: string; sources: { title: string; url: string }[]; searches: string[]; looked: string[] };

/** Runs a read-only tool for the model (search, details, summaries) and returns its text. */
export type ReadTool = (call: ToolCall) => Promise<string>;

/**
 * Ask a local, OpenAI-compatible model server for tool calls. Works with
 * llama.cpp (llama-server --jinja), Ollama, vLLM and LM Studio. With web on,
 * the model may search and read pages first (up to three rounds), then answer.
 */
export async function askModel(net: AssistantNet, config: AssistantConfig, context: string, history: ChatTurn[], text: string, baseUrl = config.baseUrl, readTool?: ReadTool): Promise<ModelAnswer> {
  const base = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  const web = config.web?.enabled ? config.web : null;
  const messages: Message[] = [{ role: "system", content: systemPrompt(context, Boolean(web)) }, ...history.slice(-8), { role: "user", content: text }];
  const sources: ModelAnswer["sources"] = [];
  const searches: string[] = [];
  const looked: string[] = [];
  // Only the tools this conversation's words point to (see toolsFor): a much shorter prompt to read.
  const shown = openAiTools(toolsFor([...history.slice(-8).filter((turn) => turn.role === "user").map((turn) => turn.content), text]));
  const offered = web ? [...shown, ...webTools] : shown;
  for (let round = 0; ; round++) {
    const message = await complete(net, base, config.model, messages, offered);
    // Some servers and templates leave the calls in the text (Qwen3 4B under llama.cpp did).
    const raw = message?.tool_calls?.length ? message.tool_calls : callsInText(message?.content);
    // Looking things up in the project: the model reads the answers and goes on (up to four rounds), like research on the web.
    const reads = raw.filter((call) => toolByName.get(call.function?.name as ToolName)?.kind === "read");
    const others = raw.filter((call) => !reads.includes(call) && !webToolNames.has(call.function?.name ?? ""));
    if (readTool && reads.length && !others.length && round < 4) {
      messages.push({ role: "assistant", content: message?.content ?? null, tool_calls: raw.map((call, i) => ({ ...call, id: call.id ?? `call_${round}_${i}`, type: "function" })) });
      for (const [i, call] of raw.entries()) {
        const id = call.id ?? `call_${round}_${i}`;
        const args = parseArgs(call.function?.arguments) ?? {};
        let result: string;
        try {
          result = webToolNames.has(call.function?.name ?? "") ? "Do the web research in a separate step." : await readTool({ tool: call.function!.name as ToolName, args });
        } catch (error) {
          result = `Error: ${error instanceof Error ? error.message : "failed"}`;
        }
        looked.push(result);
        messages.push({ role: "tool", tool_call_id: id, content: result.slice(0, 6000) });
      }
      continue;
    }
    const webCalls = raw.filter((call) => webToolNames.has(call.function?.name ?? ""));
    if (web && webCalls.length && round < 3) {
      messages.push({ role: "assistant", content: message?.content ?? null, tool_calls: raw.map((call, i) => ({ ...call, id: call.id ?? `call_${round}_${i}`, type: "function" })) });
      for (const [i, call] of raw.entries()) {
        const id = call.id ?? `call_${round}_${i}`;
        const args = parseArgs(call.function?.arguments) ?? {};
        let result: string;
        try {
          if (call.function?.name === "web_search") {
            const query = String(args.query ?? "");
            searches.push(query);
            const results = await searchWeb(net, query, web);
            result = results.length ? results.map((item, n) => `[${n + 1}] ${item.title}\n${item.url}\n${item.snippet}`).join("\n\n") : "No results.";
          } else if (call.function?.name === "read_web_page") {
            const url = String(args.url ?? "");
            result = await readPage(net, url);
            if (!sources.some((item) => item.url === url)) sources.push({ title: new URL(url).hostname, url });
          } else {
            result = "Do the project changes after the research is finished.";
          }
        } catch (error) {
          result = `Error: ${error instanceof Error ? error.message : "failed"}`;
        }
        messages.push({ role: "tool", tool_call_id: id, content: result });
      }
      continue;
    }
    const calls: ToolCall[] = [];
    for (const call of raw) {
      const name = call.function?.name as ToolName | undefined;
      if (!name || !toolByName.has(name)) continue;
      const args = parseArgs(call.function?.arguments);
      if (args) calls.push({ tool: name, args });
    }
    let reply = withoutCallText(message?.content ?? "");
    // Sources the model cited by number, or the pages it read.
    if (searches.length && !sources.length) {
      const urls = [...messages.filter((item): item is Extract<Message, { role: "tool" }> => item.role === "tool").flatMap((item) => item.content.match(/https:\/\/\S+/g) ?? [])];
      for (const url of urls.slice(0, 3)) sources.push({ title: new URL(url).hostname, url });
    }
    if (!reply && !calls.length && searches.length) reply = "I couldn't find a clear answer online.";
    // It looked things up but said nothing: show what it found rather than nothing.
    if (!reply && !calls.length && looked.length) reply = looked.join("\n\n");
    return { calls, reply, sources, searches, looked };
  }
}

/**
 * Tool calls written into the reply's text instead of `tool_calls`. Two shapes:
 * Hermes JSON (`<tool_call>{"name": …, "arguments": {…}}</tool_call>`, Qwen2.5/3)
 * and Qwen3.5's XML (`<tool_call><function=name><parameter=key>value</parameter>…`).
 */
export function callsInText(content: string | null | undefined): RawCall[] {
  const calls: RawCall[] = [];
  for (const [, inner] of (content ?? "").matchAll(/<tool_call>([\s\S]*?)<\/tool_call>/g)) {
    const body = inner!.trim();
    const xml = body.match(/^<function=([\w-]+)>([\s\S]*?)(?:<\/function>)?$/);
    if (xml) {
      const args: Record<string, unknown> = {};
      for (const [, key, value] of xml[2]!.matchAll(/<parameter=([\w-]+)>\n?([\s\S]*?)\n?<\/parameter>/g)) {
        try {
          args[key!] = JSON.parse(value!);
        } catch {
          args[key!] = value;
        }
      }
      calls.push({ type: "function", function: { name: xml[1], arguments: args } });
      continue;
    }
    try {
      const json = JSON.parse(body) as { name?: string; arguments?: string | object };
      if (json.name) calls.push({ type: "function", function: { name: json.name, arguments: json.arguments ?? {} } });
    } catch {
      // Not a call we can read; leave it out.
    }
  }
  return calls;
}

/** The reply without thinking, tool-call blocks, or stray tool-call tags. */
export function withoutCallText(content: string): string {
  return content
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/g, "")
    .replace(/<\/?tool_call>/g, "")
    .trim();
}

function parseArgs(value: string | object | undefined): Record<string, unknown> | null {
  try {
    return typeof value === "string" ? JSON.parse(value || "{}") : ((value as Record<string, unknown>) ?? {});
  } catch {
    return null;
  }
}

async function complete(net: AssistantNet, base: string, model: string, messages: Message[], tools: unknown[]) {
  const body = JSON.stringify({ model, temperature: 0.1, tools, tool_choice: "auto", messages, chat_template_kwargs: { enable_thinking: false } });
  const data = JSON.parse(await net.model(base, "/v1/chat/completions", body, 60_000)) as { choices?: { message?: { content?: string | null; tool_calls?: RawCall[] } }[] };
  return data.choices?.[0]?.message;
}

export async function pingModel(net: AssistantNet, config: AssistantConfig, baseUrl = config.baseUrl): Promise<string> {
  const base = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  const data = JSON.parse(await net.model(base, "/v1/models", null, 5000)) as { data?: { id: string }[] };
  return (data.data ?? []).map((model) => model.id).join(", ") || "connected";
}
