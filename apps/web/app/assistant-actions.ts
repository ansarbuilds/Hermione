"use server";

import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/attempt";
import {
  askModel,
  contextFor,
  defaultWeb,
  describe,
  execute,
  interpretParts,
  notUnderstood,
  partlyUnderstood,
  pinDates,
  pingModel,
  resolveCalls,
  review,
  systemPrompt,
  toolByName,
  trainingRows,
  type ChatTurn,
  type Execution,
  type PlanStep,
  type ToolCall,
} from "@hermione/core/assistant";
import { assistantIO, assistantNet } from "@/lib/assistant";
import {
  appendAssistantLog,
  clearAssistantLog,
  foldUndoSince,
  markAssistantLogUndone,
  readAssistantConfig,
  readAssistantLog,
  readWorkspace,
  saveAssistantConfig,
  stepHistory,
  undoIfNewest,
  undoMarker,
  type AssistantConfig,
} from "@/lib/local-store";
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
  /** What this answer did, for follow-ups ("same for HER-6", "oops, I meant…"). */
  calls?: ToolCall[];
  /** This answer's single undo step: Undo under it reverts exactly this, and nothing later. */
  undo?: string;
  /** A correction took back the answer before this one, so the chat can mark it undone. */
  undidPrevious?: boolean;
};

/** Where the person is when they ask: the issue or page on screen. */
export type AssistantScreen = { key?: string | null; page?: string | null };
/** The answer before this one. */
export type AssistantPrevious = { calls: ToolCall[]; undo?: string | null };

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

const destructive = new Set(["delete_issues", "clear_project", "delete_page", "archive_issues", "delete_release", "delete_sprint", "delete_label", "delete_comment"]);

/**
 * Requests that need the web go past the built-in engine; anything about this
 * project's own work stays here. Only this project's own issue keys count as
 * "about the project": "gpt-4" or "python-3" in a web search are not keys.
 */
const wantsWeb = (text: string, projectKey = "") => {
  const asksWeb = /\b(web|online|internet|google|look (it )?up online|search the web|search online)\b/i.test(text) || /\b(latest version|news about|current price|documentation for|docs for|release notes for)\b/i.test(text);
  const ownKey = projectKey ? new RegExp(`\\b${projectKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-\\d+\\b`, "i").test(text) : false;
  const aboutUs = /\b(my (issues|work|tasks|bugs)|this project|our (docs|pages|handbook|backlog|sprint)|the (current|next|active) sprint|in the backlog)\b/i.test(text);
  return asksWeb && !ownKey && !aboutUs;
};

/** Issue keys the conversation was last about, for "it" with nothing on screen. */
function recentKeys(history: ChatTurn[]): string[] {
  for (const turn of [...history].reverse().slice(0, 4)) {
    const bold = [...turn.content.matchAll(/\*\*([A-Z][A-Z0-9]{1,9}-\d+)\*\*/g)].map((match) => match[1]!);
    const plain = [...turn.content.matchAll(/\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g)].map((match) => match[1]!);
    const keys = [...new Set(bold.length ? bold : plain)];
    if (keys.length && keys.length <= 5) return keys;
  }
  return [];
}

const reply = (lines: (string | undefined | false)[]) => lines.filter(Boolean).join("\n\n");
const stepLines = (result: Execution) => result.steps.map((item) => (item.ok ? item.text : `⚠️ ${item.text}`));

/** Understand a request and carry it out: the built-in engine first, then the local model if one is set up. */
export async function ask(slug: string, text: string, history: ChatTurn[], screen: AssistantScreen | string | null = {}, previous: AssistantPrevious | null = null) {
  return attempt(async (): Promise<AssistantAnswer> => {
    const workspace = await readWorkspace(slug);
    if (!workspace) throw new Error("This project no longer exists.");
    const place: AssistantScreen = typeof screen === "string" || screen === null ? { key: screen } : screen;
    const currentKey = place.key ?? null;
    const currentPage = place.page ? (workspace.pages.find((page) => page.slug === place.page || page.title === place.page)?.title ?? null) : null;
    const meId = currentMember(workspace)?.user.id ?? null;
    const none = { steps: [], ui: [], changes: 0, needsConfirm: [] };
    const statuses = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => status.name);
    const config = await effectiveConfig();

    // "What did you just do?"
    if (/^(what did you (just )?do|what was that|why did you do that|explain (that|what you did))\b/i.test(text.trim())) {
      const last = previous?.calls ?? [];
      return { ...none, source: "builtin", reply: last.length ? `Last time I:\n${last.map((call) => `- ${describe(call)}`).join("\n")}` : "I haven't done anything yet in this chat." };
    }

    const parts = config.web && wantsWeb(text, workspace.project.key) ? null : interpretParts(text, { currentKey, statuses, currentPage, lastKeys: recentKeys(history), previous: previous?.calls });
    const builtinHasAll = Boolean(parts && parts.calls.length && !parts.missed.length);
    let calls: ToolCall[] | null = builtinHasAll ? parts!.calls : null;
    let missed: string[] = [];
    let source: AssistantAnswer["source"] = calls ? "builtin" : "none";
    let modelReply = "";
    let sources: AssistantAnswer["sources"];
    let searches: AssistantAnswer["searches"];
    if (!calls && config.provider !== "builtin") {
      try {
        const baseUrl = config.provider === "hermione" ? await ensureServer(config.hermioneModel) : config.baseUrl;
        // The model may look things up first; only reading tools run here.
        const readTool = async (call: ToolCall) => {
          if (toolByName.get(call.tool)?.kind !== "read") return "Only looking is allowed in this step.";
          const [found] = resolveCalls(workspace, meId, [call], { page: currentPage });
          const result = await execute(assistantIO, slug, [found!], false, text);
          return result.steps.map((step) => step.text).join("\n\n") || "Nothing.";
        };
        const answer = await askModel(assistantNet, config, contextFor(workspace, meId, currentKey, currentPage), history, text, baseUrl, readTool);
        calls = pinDates(answer.calls, text);
        modelReply = answer.reply;
        sources = answer.sources;
        searches = answer.searches;
        source = "model";
      } catch (error) {
        if (config.provider === "hermione") return { ...none, source: "none", reply: `Hermione AI couldn't start: ${error instanceof Error ? error.message : "no answer"}` };
        return { ...none, source: "none", reply: `I couldn't reach your model at ${config.baseUrl} (${error instanceof Error ? error.message : "no answer"}). Check it's running, or switch to the built-in engine in Settings.` };
      }
    } else if (!calls && parts?.calls.length) {
      // No model: do the parts that were understood, and say which weren't.
      calls = parts.calls;
      missed = parts.missed;
      source = "builtin";
    }
    if (!calls || calls.length === 0) {
      return { ...none, source, sources, searches, reply: modelReply || notUnderstood(text, config.provider === "builtin") };
    }

    // "All bugs in review" becomes the keys it matches now, so the plan or the question names exactly what will change.
    calls = resolveCalls(workspace, meId, calls, { page: currentPage });
    const empty = calls.find((call) => typeof call.args.query === "string" && Array.isArray(call.args.keys) && call.args.keys.length === 0);
    if (empty) return { ...none, source, sources, searches, reply: `No issues match “${String(empty.args.query)}”, so I didn't change anything.` };
    const checked = review(calls, source === "model" ? "model" : "builtin");
    if (checked.refuse) return { ...none, source, sources, searches, reply: checked.refuse };
    // A correction that still needs a plan or an OK leaves the last answer alone: nothing is taken back until the fix runs.
    const waits = Boolean(checked.plan) || calls.some((call) => toolByName.get(call.tool)?.confirm);
    const keepLast = parts?.correction && waits && previous?.undo ? "Your last change is still there; Undo under it takes it back." : "";
    if (checked.plan) {
      return { ...none, plan: checked.plan, source, sources, searches, reply: reply([modelReply, "Here's the plan. Untick anything you don't want, then Apply.", keepLast, missed.length > 0 && partlyUnderstood(missed)]) };
    }

    // "Oops, I meant in progress": take back the last answer, only if nothing has happened since, then do the fix.
    let undid = "";
    let undidPrevious = false;
    if (parts?.correction && source === "builtin" && previous?.undo && !waits) {
      const state = await undoIfNewest(slug, previous.undo);
      if (state === "undone") {
        undidPrevious = true;
        calls = resolveCalls((await readWorkspace(slug)) ?? workspace, meId, calls, { page: currentPage });
      }
    }
    const before = await undoMarker(slug);
    const result = await execute(assistantIO, slug, calls, false, text);
    if (undidPrevious) {
      if (result.changes) undid = "Undid that and did this instead:";
      else {
        // The fix didn't go through: put the last answer back rather than leave nothing.
        await redoLast(slug);
        undidPrevious = false;
        undid = "That didn't work, so I left your last change as it was.";
      }
    }
    const undo = result.changes ? ((await foldUndoSince(slug, before, `Assistant: “${text.slice(0, 60)}”`)) ?? undefined) : undefined;
    if (result.changes) revalidatePath(`/w/${slug}`, "layout");
    const logId = await log(slug, text, source === "model" ? "model" : "builtin", calls, result, config.learn ? learning(workspace, history, currentKey, Boolean(config.web)) : undefined);
    // "Open How we work": the client routes by slug, so look the page up here.
    result.ui = result.ui.map((call) => {
      if (call.tool !== "navigate" || typeof call.args.page !== "string") return call;
      const wanted = call.args.page.toLowerCase().replace(/^the\s+/, "").replace(/\s+page$/, "");
      const page = workspace.pages.find((item) => item.title.toLowerCase() === wanted) ?? workspace.pages.find((item) => item.title.toLowerCase().includes(wanted));
      return page ? { ...call, args: { ...call.args, page: page.title, pageSlug: page.slug } } : call;
    });
    const lost = result.ui.find((call) => call.tool === "navigate" && typeof call.args.page === "string" && !call.args.pageSlug);
    const lines = [...stepLines(result), ...(lost ? [`I couldn't find a page called “${String(lost.args.page)}”.`] : [])];
    const asking = result.needsConfirm.length && !lines.length ? [result.needsConfirm.some((call) => destructive.has(call.tool)) ? "This deletes or hides things, so I'll wait for your OK. Deleted things go to the Trash for 30 days, and Undo brings them back." : "This needs your OK first."] : [];
    return { ...result, source, sources, searches, logId, undo, calls, undidPrevious, reply: reply([undid, modelReply, ...lines, ...asking, keepLast, missed.length > 0 && partlyUnderstood(missed)]) };
  });
}

function learning(workspace: NonNullable<Awaited<ReturnType<typeof readWorkspace>>>, history: ChatTurn[], currentKey: string | null, web: boolean) {
  const me = currentMember(workspace);
  return { history, context: systemPrompt(contextFor(workspace, me?.user.id ?? null, currentKey), web) };
}

/** Run steps the person confirmed: a plan's ticked steps, completing a sprint, archiving. */
export async function confirmSteps(slug: string, calls: ToolCall[], request?: string, history: ChatTurn[] = [], currentKey: string | null = null, source: "builtin" | "model" = "model") {
  return attempt(async (): Promise<AssistantAnswer> => {
    const before = await undoMarker(slug);
    const result = await execute(assistantIO, slug, calls, true, request);
    const undo = result.changes ? ((await foldUndoSince(slug, before, `Assistant: “${(request ?? "confirmed").slice(0, 60)}”`)) ?? undefined) : undefined;
    if (result.changes) revalidatePath(`/w/${slug}`, "layout");
    let logId: string | undefined;
    if (request) {
      const config = await readAssistantConfig();
      const workspace = config.learn ? await readWorkspace(slug) : null;
      logId = await log(slug, request, source, calls, result, workspace ? learning(workspace, history, currentKey, Boolean(config.web?.enabled)) : undefined);
    }
    return { ...result, source: "builtin", logId, undo, calls, reply: stepLines(result).join("\n\n") };
  });
}

/**
 * Undo one answer. Only when it is still the newest change: if something was
 * saved since, undoing "the last step" would take back the wrong thing.
 */
export async function undoAnswer(slug: string, marker: string | null, count = 1) {
  return attempt(async (): Promise<{ state: "undone" | "later" | "gone"; message: string }> => {
    if (!marker) {
      // An answer from before markers: step back as many saves as it made.
      for (let i = 0; i < Math.max(1, count); i++) if (!(await stepHistory(slug, "undo"))) break;
      revalidatePath(`/w/${slug}`, "layout");
      return { state: "undone", message: "Undone." };
    }
    const state = await undoIfNewest(slug, marker);
    if (state === "undone") revalidatePath(`/w/${slug}`, "layout");
    return {
      state,
      message:
        state === "undone"
          ? "Undone."
          : state === "later"
            ? "Other changes were made after this one. Undo those first, or open History (⇧⌘H) to go back to before it."
            : "This can't be undone any more: it's gone from the undo history.",
    };
  });
}

/** "Redo" from the chat: put back the last thing undone. */
export async function redoLast(slug: string) {
  return attempt(async () => {
    const moved = await stepHistory(slug, "redo");
    if (moved) revalidatePath(`/w/${slug}`, "layout");
    return moved;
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
