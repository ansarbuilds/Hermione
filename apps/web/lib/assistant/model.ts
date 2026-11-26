import "server-only";
import type { AssistantConfig } from "@/lib/local-store";
import { openAiTools, toolByName, type ToolCall, type ToolName } from "./tools";

export type ChatTurn = { role: "user" | "assistant"; content: string };

const system = (context: string) => `You are Hermione's assistant. You work only inside this app: you change issues, sprints, pages and settings by calling tools. You never browse the web.
Rules:
- Call tools to do what is asked; use issue keys exactly as listed. Ask a short question only when a request is truly ambiguous.
- For questions about the work, call search_issues or summarize instead of guessing.
- Several changes can be several tool calls.
- Reply in one or two plain sentences.

${context}`;

/**
 * Ask a local, OpenAI-compatible model server for tool calls. Works with
 * llama.cpp (llama-server --jinja), Ollama, vLLM and LM Studio.
 */
export async function askModel(config: AssistantConfig, context: string, history: ChatTurn[], text: string): Promise<{ calls: ToolCall[]; reply: string }> {
  const base = config.baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        temperature: 0.1,
        tools: openAiTools(),
        tool_choice: "auto",
        messages: [{ role: "system", content: system(context) }, ...history.slice(-8), { role: "user", content: text }],
      }),
    });
    if (!response.ok) throw new Error(`The model server answered ${response.status}.`);
    const data = (await response.json()) as {
      choices?: { message?: { content?: string | null; tool_calls?: { function?: { name?: string; arguments?: string | object } }[] } }[];
    };
    const message = data.choices?.[0]?.message;
    const calls: ToolCall[] = [];
    for (const call of message?.tool_calls ?? []) {
      const name = call.function?.name as ToolName | undefined;
      if (!name || !toolByName.has(name)) continue;
      let args: Record<string, unknown> = {};
      try {
        args = typeof call.function?.arguments === "string" ? JSON.parse(call.function.arguments || "{}") : ((call.function?.arguments as Record<string, unknown>) ?? {});
      } catch {
        continue;
      }
      calls.push({ tool: name, args });
    }
    return { calls, reply: (message?.content ?? "").trim() };
  } finally {
    clearTimeout(timer);
  }
}

export async function pingModel(config: AssistantConfig): Promise<string> {
  const base = config.baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  const response = await fetch(`${base}/v1/models`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`The server answered ${response.status}.`);
  const data = (await response.json()) as { data?: { id: string }[] };
  return (data.data ?? []).map((model) => model.id).join(", ") || "connected";
}
