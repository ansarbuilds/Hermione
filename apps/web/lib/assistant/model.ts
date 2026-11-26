import "server-only";
import type { AssistantConfig } from "@/lib/local-store";
import { openAiTools, toolByName, type ToolCall, type ToolName } from "./tools";
import { systemPrompt } from "./prompt";
import { readPage, searchWeb, webToolNames, webTools } from "./web";

export type ChatTurn = { role: "user" | "assistant"; content: string };



type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: RawCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
type RawCall = { id?: string; type?: "function"; function?: { name?: string; arguments?: string | object } };

export type ModelAnswer = { calls: ToolCall[]; reply: string; sources: { title: string; url: string }[]; searches: string[] };

/**
 * Ask a local, OpenAI-compatible model server for tool calls. Works with
 * llama.cpp (llama-server --jinja), Ollama, vLLM and LM Studio. With web on,
 * the model may search and read pages first (up to three rounds), then answer.
 */
export async function askModel(config: AssistantConfig, context: string, history: ChatTurn[], text: string, baseUrl = config.baseUrl): Promise<ModelAnswer> {
  const base = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  const web = config.web?.enabled ? config.web : null;
  const messages: Message[] = [{ role: "system", content: systemPrompt(context, Boolean(web)) }, ...history.slice(-8), { role: "user", content: text }];
  const sources: ModelAnswer["sources"] = [];
  const searches: string[] = [];
  for (let round = 0; ; round++) {
    const message = await complete(base, config.model, messages, web ? [...openAiTools(), ...webTools] : openAiTools());
    const raw = message?.tool_calls ?? [];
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
            const results = await searchWeb(query, web);
            result = results.length ? results.map((item, n) => `[${n + 1}] ${item.title}\n${item.url}\n${item.snippet}`).join("\n\n") : "No results.";
          } else if (call.function?.name === "read_web_page") {
            const url = String(args.url ?? "");
            result = await readPage(url);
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
    let reply = (message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    // Sources the model cited by number, or the pages it read.
    if (searches.length && !sources.length) {
      const urls = [...messages.filter((item): item is Extract<Message, { role: "tool" }> => item.role === "tool").flatMap((item) => item.content.match(/https:\/\/\S+/g) ?? [])];
      for (const url of urls.slice(0, 3)) sources.push({ title: new URL(url).hostname, url });
    }
    if (!reply && !calls.length && searches.length) reply = "I couldn't find a clear answer online.";
    return { calls, reply, sources, searches };
  }
}

function parseArgs(value: string | object | undefined): Record<string, unknown> | null {
  try {
    return typeof value === "string" ? JSON.parse(value || "{}") : ((value as Record<string, unknown>) ?? {});
  } catch {
    return null;
  }
}

async function complete(base: string, model: string, messages: Message[], tools: unknown[]) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({ model, temperature: 0.1, tools, tool_choice: "auto", messages, chat_template_kwargs: { enable_thinking: false } }),
    });
    if (!response.ok) throw new Error(`The model server answered ${response.status}.`);
    const data = (await response.json()) as { choices?: { message?: { content?: string | null; tool_calls?: RawCall[] } }[] };
    return data.choices?.[0]?.message;
  } finally {
    clearTimeout(timer);
  }
}

export async function pingModel(config: AssistantConfig, baseUrl = config.baseUrl): Promise<string> {
  const base = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  const response = await fetch(`${base}/v1/models`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`The server answered ${response.status}.`);
  const data = (await response.json()) as { data?: { id: string }[] };
  return (data.data ?? []).map((model) => model.id).join(", ") || "connected";
}
