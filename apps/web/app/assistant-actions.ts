"use server";

import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/attempt";
import { askModel, contextFor, defaultWeb, execute, interpret, pingModel, review, systemPrompt, trainingRows, type ChatTurn, type Execution, type PlanStep, type ToolCall } from "@hermione/core/assistant";
import { assistantIO, assistantNet } from "@/lib/assistant";
import { appendAssistantLog, clearAssistantLog, markAssistantLogUndone, readAssistantConfig, readAssistantLog, readWorkspace, saveAssistantConfig, type AssistantConfig } from "@/lib/local-store";
import { cancelDownload, catalog, ensureServer, modelsView, pauseDownload, removeModel, startDownload, stopServer } from "@/lib/models";
import { currentMember } from "@/lib/workspace";
import { planStatus } from "./plan-actions";

export type AssistantAnswer = Execution & {
  reply: string;
  source: "builtin" | "model" | "none";
  sources?: { title: string; url: string }[];
  searches?: string[];
  /** Several changes, shown in words before anything runs (D6). */
  plan?: PlanStep[];
  /** The action log entry for this answer, so Undo can mark it (D17). */
  logId?: string;
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Note what the assistant did (D17); with "learn" on, also what it saw (D14). */
async function log(slug: string, request: string, source: "builtin" | "model", calls: ToolCall[], result: Execution, learn?: { history: ChatTurn[]; context: string }) {
  if (!calls.length) return undefined;
  const id = newId();
  try {
    await appendAssistantLog({
      id,
      at: new Date().toISOString(),
      slug,
      request: request.slice(0, 2000),
      source,
      calls,
      results: result.steps.map((step) => ({ ok: step.ok, text: step.text })),
      changes: result.changes,
      ...(learn ? { history: learn.history.slice(-8), context: learn.context } : {}),
    });
  } catch (error) {
    // The log is a convenience: a failure to write it never fails the request.
    console.error("Couldn't write the assistant log", error);
  }
  return id;
}

/** The config as it may be used right now: Pro choices fall back to free ones when the plan doesn't include them. */
async function effectiveConfig(): Promise<AssistantConfig> {
  const config = await readAssistantConfig();
  const { features } = await planStatus();
  const provider = config.provider === "hermione" && !features.includes("hermione_ai") ? "builtin" : config.provider;
  const web = config.web?.enabled && features.includes("hermione_web") && provider !== "builtin" ? config.web : undefined;
  return { ...config, provider, web };
}

/** Requests that need the web go past the built-in engine. */
const wantsWeb = (text: string) => /\b(web|online|internet|google|look (it )?up|search for .* (docs?|news|online))\b|\b(latest|news|current price|documentation for)\b/i.test(text);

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
    const config = await effectiveConfig();
    let calls = config.web && wantsWeb(text) ? null : interpret(text, { currentKey, statuses });
    let source: AssistantAnswer["source"] = calls ? "builtin" : "none";
    let modelReply = "";
    let sources: AssistantAnswer["sources"];
    let searches: AssistantAnswer["searches"];
    if (!calls && config.provider !== "builtin") {
      try {
        const me = currentMember(workspace);
        const baseUrl = config.provider === "hermione" ? await ensureServer(config.hermioneModel) : config.baseUrl;
        const answer = await askModel(assistantNet, config, contextFor(workspace, me?.user.id ?? null, currentKey), history, text, baseUrl);
        calls = answer.calls;
        modelReply = answer.reply;
        sources = answer.sources;
        searches = answer.searches;
        source = "model";
      } catch (error) {
        if (config.provider === "hermione") {
          return { steps: [], ui: [], changes: 0, needsConfirm: [], source: "none", reply: `Hermione AI couldn't start: ${error instanceof Error ? error.message : "no answer"}` };
        }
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
      return { steps: [], ui: [], changes: 0, needsConfirm: [], source, sources, searches, reply: modelReply || (/^(hi|hello|hey|help|\?)/i.test(text.trim()) ? help : `I didn't catch that.\n\n${help}`) };
    }
    const checked = review(calls, source === "model" ? "model" : "builtin");
    if (checked.refuse) return { steps: [], ui: [], changes: 0, needsConfirm: [], source, sources, searches, reply: checked.refuse };
    if (checked.plan) {
      return { steps: [], ui: [], changes: 0, needsConfirm: [], plan: checked.plan, source, sources, searches, reply: [modelReply, "Here's the plan. Untick anything you don't want, then Apply."].filter(Boolean).join("\n\n") };
    }
    const result = await execute(assistantIO, slug, calls, false, text);
    if (result.changes) revalidatePath(`/w/${slug}`, "layout");
    const logId = await log(slug, text, source === "model" ? "model" : "builtin", calls, result, config.learn ? learning(workspace, history, currentKey, Boolean(config.web)) : undefined);
    const lines = result.steps.map((item) => (item.ok ? item.text : `⚠️ ${item.text}`));
    return { ...result, source, sources, searches, logId, reply: [modelReply, ...lines].filter(Boolean).join("\n\n") };
  });
}

function learning(workspace: NonNullable<Awaited<ReturnType<typeof readWorkspace>>>, history: ChatTurn[], currentKey: string | null, web: boolean) {
  const me = currentMember(workspace);
  return { history, context: systemPrompt(contextFor(workspace, me?.user.id ?? null, currentKey), web) };
}

/** Run steps the person confirmed: a plan's ticked steps, completing a sprint, archiving. */
export async function confirmSteps(slug: string, calls: ToolCall[], request?: string, history: ChatTurn[] = [], currentKey: string | null = null, source: "builtin" | "model" = "model") {
  return attempt(async (): Promise<AssistantAnswer> => {
    const result = await execute(assistantIO, slug, calls, true, request);
    if (result.changes) revalidatePath(`/w/${slug}`, "layout");
    let logId: string | undefined;
    if (request) {
      const config = await readAssistantConfig();
      const workspace = config.learn ? await readWorkspace(slug) : null;
      logId = await log(slug, request, source, calls, result, workspace ? learning(workspace, history, currentKey, Boolean(config.web?.enabled)) : undefined);
    }
    return { ...result, source: "builtin", logId, reply: result.steps.map((item) => (item.ok ? item.text : `⚠️ ${item.text}`)).join("\n\n") };
  });
}

/** The person undid an answer: keep that out of training data. */
export async function markUndone(logId: string) {
  return attempt(async () => markAssistantLogUndone(logId));
}

export async function assistantLog() {
  return attempt(async () => (await readAssistantLog()).slice(-50).reverse());
}

export async function clearAssistantActions() {
  return attempt(async () => clearAssistantLog());
}

/** The log's usable entries as JSONL for ml/train.py. */
export async function exportTrainingData() {
  return attempt(async () => trainingRows(await readAssistantLog()));
}

export async function getAssistantConfig() {
  return readAssistantConfig();
}

export async function setAssistantConfig(config: AssistantConfig) {
  return attempt(async () => {
    const baseUrl = config.baseUrl.trim();
    const { features } = await planStatus();
    if (config.provider === "local" && !/^https?:\/\/[^\s]+$/i.test(baseUrl)) throw new Error("Use a full address like http://127.0.0.1:8080.");
    if (config.provider === "hermione" && !features.includes("hermione_ai")) throw new Error("Hermione AI comes with Hermione Pro.");
    const web = { ...defaultWeb, ...(config.web ?? {}) };
    if (web.enabled && !features.includes("hermione_web")) throw new Error("Web answers come with Hermione Pro.");
    if (web.enabled && web.engine === "searxng" && !/^https?:\/\/[^\s]+$/i.test(web.searxngUrl.trim())) throw new Error("Use a full SearXNG address like http://127.0.0.1:8888.");
    if (web.enabled && web.engine === "brave" && !web.braveKey.trim()) throw new Error("Add your Brave Search API key.");
    const provider = config.provider === "local" || config.provider === "hermione" ? config.provider : "builtin";
    if (provider !== "hermione") stopServer();
    await saveAssistantConfig({ provider, baseUrl, model: config.model.trim() || "hermione", hermioneModel: config.hermioneModel, learn: Boolean(config.learn), web: { ...web, searxngUrl: web.searxngUrl.trim(), braveKey: web.braveKey.trim() } });
  });
}

export async function testAssistant(config: AssistantConfig) {
  return attempt(async () => pingModel(assistantNet, config));
}

export async function hermioneModels(refresh = false) {
  if (refresh) await catalog(true);
  return modelsView();
}

async function requireAi() {
  const { features } = await planStatus();
  if (!features.includes("hermione_ai")) throw new Error("Hermione AI comes with Hermione Pro.");
}

export async function downloadHermioneModel(id: string) {
  return attempt(async () => {
    await requireAi();
    await startDownload(id);
  });
}

export async function pauseHermioneModel(id: string) {
  return attempt(async () => pauseDownload(id));
}

export async function cancelHermioneModel(id: string) {
  return attempt(async () => cancelDownload(id));
}

export async function deleteHermioneModel(id: string) {
  return attempt(async () => removeModel(id));
}

/** Start the chosen model and check it answers. */
export async function startHermioneModel(id: string) {
  return attempt(async () => {
    await requireAi();
    const url = await ensureServer(id);
    return pingModel(assistantNet, { provider: "local", baseUrl: url, model: "hermione" }, url);
  });
}
