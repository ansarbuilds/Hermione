"use server";

import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/attempt";
import { interpret } from "@/lib/assistant/engine";
import { contextFor, execute, type Execution } from "@/lib/assistant/execute";
import { askModel, pingModel, type ChatTurn } from "@/lib/assistant/model";
import type { ToolCall } from "@/lib/assistant/tools";
import { readAssistantConfig, readWorkspace, saveAssistantConfig, type AssistantConfig } from "@/lib/local-store";
import { currentMember } from "@/lib/workspace";

export type AssistantAnswer = Execution & { reply: string; source: "builtin" | "model" | "none" };

const help = `I can change things in this project for you. Try:
- “Create a bug: checkout fails on Safari, high priority, for @priya”
- “Move HER-5 to done and assign HER-2 to me”
- “Plan the next sprint with 20 points”
- “What's assigned to me?” or “How's the sprint going?”
- “Write a page called Release checklist”
- “Switch to dark mode” or “Make the text bigger”`;

/** Understand a request and carry it out: the built-in engine first, then the local model if one is set up. */
export async function ask(slug: string, text: string, history: ChatTurn[], currentKey: string | null) {
  return attempt(async (): Promise<AssistantAnswer> => {
    const workspace = await readWorkspace(slug);
    if (!workspace) throw new Error("This project no longer exists.");
    const statuses = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => status.name);
    const config = await readAssistantConfig();
    let calls = interpret(text, { currentKey, statuses });
    let source: AssistantAnswer["source"] = calls ? "builtin" : "none";
    let modelReply = "";
    if (!calls && config.provider === "local") {
      try {
        const me = currentMember(workspace);
        const answer = await askModel(config, contextFor(workspace, me?.user.id ?? null, currentKey), history, text);
        calls = answer.calls;
        modelReply = answer.reply;
        source = "model";
      } catch (error) {
        return {
          steps: [],
          ui: [],
          changes: 0,
          needsConfirm: [],
          source: "none",
          reply: `I couldn't reach your model at ${config.baseUrl} (${error instanceof Error ? error.message : "no answer"}). Check it's running, or switch to the built-in engine in Settings.`,
        };
      }
    }
    if (!calls || calls.length === 0) {
      return { steps: [], ui: [], changes: 0, needsConfirm: [], source, reply: modelReply || (/^(hi|hello|hey|help|\?)/i.test(text.trim()) ? help : `I didn't catch that.\n\n${help}`) };
    }
    const result = await execute(slug, calls);
    if (result.changes) revalidatePath(`/w/${slug}`, "layout");
    const lines = result.steps.map((item) => (item.ok ? item.text : `⚠️ ${item.text}`));
    return { ...result, source, reply: [modelReply, ...lines].filter(Boolean).join("\n\n") };
  });
}

/** Run steps the person confirmed (completing a sprint, archiving). */
export async function confirmSteps(slug: string, calls: ToolCall[]) {
  return attempt(async (): Promise<AssistantAnswer> => {
    const result = await execute(slug, calls, true);
    if (result.changes) revalidatePath(`/w/${slug}`, "layout");
    return { ...result, source: "builtin", reply: result.steps.map((item) => (item.ok ? item.text : `⚠️ ${item.text}`)).join("\n\n") };
  });
}

export async function getAssistantConfig() {
  return readAssistantConfig();
}

export async function setAssistantConfig(config: AssistantConfig) {
  return attempt(async () => {
    const baseUrl = config.baseUrl.trim();
    if (config.provider === "local" && !/^https?:\/\/[^\s]+$/i.test(baseUrl)) throw new Error("Use a full address like http://127.0.0.1:8080.");
    await saveAssistantConfig({ provider: config.provider === "local" ? "local" : "builtin", baseUrl, model: config.model.trim() || "hermione" });
  });
}

export async function testAssistant(config: AssistantConfig) {
  return attempt(async () => pingModel(config));
}
