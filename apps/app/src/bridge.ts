import { currentMember } from "@hermione/core";
import { describe, execute, resolveCalls, toolByName, tools, type ToolCall } from "@hermione/core/assistant";
import { inTauri, tauriCommands as commands } from "@hermione/core/tauri";
import { ask } from "@/app/assistant-actions";
import { assistantIO } from "./assistant";
import { foldUndoSince, lastOpenedWorkspace, listWorkspaces, readWorkspace, undoMarker } from "./data";

// The page's half of the bridge for AI apps (apps/desktop/src-tauri/src/bridge.rs,
// docs/guide/ai-apps.md). Claude Code, Delta, Antigravity and other MCP
// clients send requests through mcp/hermione-mcp.mjs; they run here, with the
// same tools and assistant as the window, so a change shows at once and
// Undo takes it back.

type Request = { op?: string; project?: string; tool?: string; args?: Record<string, unknown>; confirm?: boolean; text?: string; client?: string };
type Answer = { text: string; error?: boolean } | { projects: unknown[] } | { tools: unknown[] };

/** Tools an outside app may call: everything but the ones that move this window around. */
export const bridgeTools = tools.filter((tool) => tool.kind !== "ui");

const clientName = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 40) : "An AI app");

/** A project by slug, key or name; the one open last when none is given. */
export async function projectFor(raw: unknown): Promise<string> {
  const list = (await listWorkspaces()).filter((item) => !item.archived);
  const wanted = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!wanted) {
    const last = await lastOpenedWorkspace();
    if (!last) throw new Error("There are no projects yet.");
    return last;
  }
  const found = list.find((item) => item.slug === wanted || item.key.toLowerCase() === wanted || item.name.toLowerCase() === wanted) ?? list.find((item) => item.name.toLowerCase().includes(wanted));
  if (!found) throw new Error(`No project called “${String(raw)}”. Projects: ${list.map((item) => `${item.name} (${item.key})`).join(", ")}.`);
  return found.slug;
}

export async function answer(request: Request): Promise<Answer> {
  switch (request.op) {
    case "projects":
      return { projects: (await listWorkspaces()).filter((item) => !item.archived).map(({ slug, name, key }) => ({ slug, name, key })) };
    case "tools":
      return { tools: bridgeTools.map(({ name, description, kind, confirm, parameters }) => ({ name, description, kind, confirm: Boolean(confirm), parameters })) };
    case "call":
      return call(request);
    case "ask": {
      const text = typeof request.text === "string" ? request.text.trim() : "";
      if (!text) return { text: "Say what you'd like Hermione to do.", error: true };
      const slug = await projectFor(request.project);
      const result = await ask(slug, text, [], {});
      if (!result.ok) return { text: result.error, error: true };
      const value = result.value;
      if (value.plan?.length) {
        return { text: `${value.reply}\n\n${value.plan.map((step) => `- ${step.text}`).join("\n")}\n\nNothing has changed yet. Apply it in Hermione's assistant, or make these changes with the tools one by one.` };
      }
      return { text: value.reply || "Done." };
    }
    default:
      return { text: `Unknown request “${String(request.op)}”.`, error: true };
  }
}

async function call(request: Request): Promise<Answer> {
  const spec = request.tool ? toolByName.get(request.tool as ToolCall["tool"]) : undefined;
  if (!spec || spec.kind === "ui") return { text: `There's no tool called “${String(request.tool)}”.`, error: true };
  const slug = await projectFor(request.project);
  const workspace = await readWorkspace(slug);
  if (!workspace) throw new Error("That project no longer exists.");
  const meId = currentMember(workspace)?.user.id ?? null;
  const [resolved] = resolveCalls(workspace, meId, [{ tool: spec.name, args: request.args ?? {} }]);
  if (typeof resolved!.args.query === "string" && Array.isArray(resolved!.args.keys) && resolved!.args.keys.length === 0) {
    return { text: `No issues match “${resolved!.args.query}”, so nothing changed.` };
  }
  // Deleting, archiving and the like wait for the person's OK, as they do in the window.
  if (spec.confirm && request.confirm !== true) {
    return { text: `This would ${describe(resolved!).replace(/^./, (first) => first.toLowerCase())}. It needs the person's OK: ask them, then call again with confirm: true.` };
  }
  const client = clientName(request.client);
  const before = spec.kind === "write" ? await undoMarker(slug) : null;
  const result = await execute(assistantIO, slug, [resolved!], request.confirm === true, `${client}: ${spec.name}`);
  if (result.changes) await foldUndoSince(slug, before, `${client}: ${describe(resolved!)}`);
  const text = result.steps.map((step) => (step.ok ? step.text : `Couldn't: ${step.text}`)).join("\n\n");
  return { text: text || (result.needsConfirm.length ? "This needs the person's OK: ask them, then call again with confirm: true." : "Done."), error: result.steps.some((step) => !step.ok) || undefined };
}

let started = false;

/** Take requests from the desktop app until the window closes. Only the main window does this. */
export function startBridge() {
  if (started || !inTauri()) return;
  const label = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata?.currentWindow?.label;
  if (label && label !== "main") return;
  started = true;
  void (async () => {
    for (;;) {
      const request = await commands.bridgeNext().catch(() => null);
      if (!request) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
      // One at a time, in the order they came, like changes made in the window.
      let reply: Answer;
      try {
        reply = await answer(JSON.parse(request.body) as Request);
      } catch (error) {
        reply = { text: error instanceof Error ? error.message : "That didn't work.", error: true };
      }
      await commands.bridgeReply(request.id, JSON.stringify(reply)).catch(() => {});
    }
  })();
}
