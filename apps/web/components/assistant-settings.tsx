"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { assistantLog, clearAssistantActions, exportTrainingData, setAssistantConfig, testAssistant } from "@/app/assistant-actions";
import type { AssistantConfig, AssistantLogEntry, WebConfig } from "@/lib/local-store";
import { TextFileButton } from "./file-links";
import type { ModelsView } from "@/lib/models";
import type { Feature } from "@/lib/plans";
import { Icon } from "./icons";
import { ModelManager } from "./model-manager";
import { ProBadge } from "./plan-settings";
import { toast } from "./toaster";
import { useAction } from "./use-action";

const defaultWeb: WebConfig = { enabled: false, engine: "searxng", searxngUrl: "http://127.0.0.1:8888", braveKey: "" };

export function AssistantSettings({ initial, features, models }: { initial: AssistantConfig; features: Feature[]; models: ModelsView }) {
  const { run } = useAction();
  const router = useRouter();
  const pathname = usePathname();
  const [config, setConfig] = useState<AssistantConfig>({ ...initial, web: { ...defaultWeb, ...(initial.web ?? {}) } });
  const [status, setStatus] = useState<string | null>(null);
  const hasAi = features.includes("hermione_ai");
  const hasWeb = features.includes("hermione_web");
  const web = config.web ?? defaultWeb;
  const choice = (provider: AssistantConfig["provider"], icon: "zap" | "sparkles" | "hard-drive", title: string, detail: string, pro = false) => (
    <button
      type="button"
      role="radio"
      aria-checked={config.provider === provider}
      className="choice"
      onClick={() => {
        if (pro && !hasAi) {
          router.push(`${pathname}?section=plan`);
          toast({ message: "Hermione AI comes with Hermione Pro.", tone: "default" });
          return;
        }
        setConfig({ ...config, provider });
      }}
    >
      <strong>
        <Icon name={icon} size={15} /> {title} {pro ? <ProBadge small /> : null}
      </strong>
      <span className="muted">{detail}</span>
    </button>
  );

  return (
    <section className="settings-section" id="assistant" aria-labelledby="assistant-title">
      <div className="settings-intro">
        <h2 id="assistant-title">Assistant</h2>
        <p className="muted">
          Press ⌘J to ask Hermione to do things. The built-in engine handles common requests instantly. A model takes over everything else, on this Mac. Your projects never leave it.
        </p>
      </div>
      <div className="settings-body">
        <div className="provider-choice provider-choice-3" role="radiogroup" aria-label="Assistant engine">
          {choice("builtin", "zap", "Built-in", "Fast and offline. Understands everyday commands.")}
          {choice("hermione", "sparkles", "Hermione AI", "Hermione's own model, downloaded once, runs here.", true)}
          {choice("local", "hard-drive", "Your model", "Any llama.cpp, Ollama or LM Studio server you run.")}
        </div>

        {config.provider === "hermione" ? <ModelManager initial={models} selected={config.hermioneModel} onSelect={(id) => setConfig({ ...config, hermioneModel: id })} /> : null}
        {config.provider === "local" ? (
          <form className="settings-form" onSubmit={(event) => event.preventDefault()}>
            <label className="field">
              <span>Server address</span>
              <input value={config.baseUrl} placeholder="http://127.0.0.1:8080" onChange={(event) => setConfig({ ...config, baseUrl: event.target.value })} />
            </label>
            <label className="field">
              <span>Model name</span>
              <input value={config.model} placeholder="hermione" onChange={(event) => setConfig({ ...config, model: event.target.value })} />
            </label>
            <p className="field-wide muted key-preview">
              llama.cpp: <code>llama-server -m hermione.gguf --jinja --port 8080</code>. Ollama: address <code>http://127.0.0.1:11434</code>, model <code>hermione</code>
            </p>
            <div className="form-actions field-wide">
              <button
                type="button"
                className="button button-sm button-ghost"
                onClick={async () => {
                  setStatus("Checking…");
                  const result = await testAssistant(config);
                  setStatus(result.ok ? `Connected: ${result.value}` : result.error);
                }}
              >
                Test connection
              </button>
              {status ? <span className="muted">{status}</span> : null}
            </div>
          </form>
        ) : null}

        {config.provider !== "builtin" ? (
          <div className="web-card">
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={web.enabled}
                onChange={(event) => {
                  if (event.target.checked && !hasWeb) {
                    router.push(`${pathname}?section=plan`);
                    toast({ message: "Web answers come with Hermione Pro.", tone: "default" });
                    return;
                  }
                  setConfig({ ...config, web: { ...web, enabled: event.target.checked } });
                }}
              />
              <span>
                <strong>
                  <Icon name="globe" size={14} /> Answer with the web <ProBadge small />
                </strong>
                <span className="muted">
                  “What changed in React 19.3?” or “Find the Stripe docs for refunds”. Only the search words leave this Mac, never your projects. Every answer lists its sources.
                </span>
              </span>
            </label>
            {web.enabled ? (
              <div className="settings-form">
                <div className="segmented field-wide" role="radiogroup" aria-label="Search engine">
                  {(
                    [
                      ["searxng", "SearXNG (free, private)"],
                      ["brave", "Brave Search API"],
                    ] as const
                  ).map(([engine, label]) => (
                    <button key={engine} type="button" role="radio" aria-checked={web.engine === engine} className="chip" onClick={() => setConfig({ ...config, web: { ...web, engine } })}>
                      {label}
                    </button>
                  ))}
                </div>
                {web.engine === "searxng" ? (
                  <label className="field field-wide">
                    <span>SearXNG address</span>
                    <input value={web.searxngUrl} placeholder="http://127.0.0.1:8888" onChange={(event) => setConfig({ ...config, web: { ...web, searxngUrl: event.target.value } })} />
                  </label>
                ) : (
                  <label className="field field-wide">
                    <span>Brave Search API key</span>
                    <input type="password" autoComplete="off" value={web.braveKey} placeholder="From api-dashboard.search.brave.com" onChange={(event) => setConfig({ ...config, web: { ...web, braveKey: event.target.value } })} />
                  </label>
                )}
                <p className="field-wide muted key-preview">
                  {web.engine === "searxng" ? (
                    <>
                      Run your own: <code>docker run -p 8888:8080 searxng/searxng</code>, with <code>json</code> in its formats.
                    </>
                  ) : (
                    "Brave doesn't keep a profile of you; you pay Brave directly for searches."
                  )}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        <label className="toggle-row">
          <input type="checkbox" checked={Boolean(config.learn)} onChange={(event) => setConfig({ ...config, learn: event.target.checked })} />
          <span>
            <strong>Keep examples to improve the model</strong>
            <span className="muted">With each action below, also keep what the assistant saw, so you can export it as training data. It stays on this Mac.</span>
          </span>
        </label>

        <div className="form-actions">
          <button
            type="button"
            className="button button-sm"
            onClick={() => void run(() => setAssistantConfig(config), "Assistant settings saved.")}
          >
            Save
          </button>
        </div>

        <AiApps />

        <RecentActions learn={Boolean(initial.learn)} />
      </div>
    </section>
  );
}

const MCP_SCRIPT = "/Applications/Hermione.app/Contents/Resources/mcp/hermione-mcp.mjs";

/** Claude Code, Delta, Antigravity and other MCP apps can use Hermione's tools (docs/guide/ai-apps.md). Desktop only. */
function AiApps() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => setDesktop(typeof window !== "undefined" && "__TAURI_INTERNALS__" in window), []);
  if (!desktop) return null;
  const claude = `claude mcp add --scope user hermione -- node "${MCP_SCRIPT}"`;
  const json = JSON.stringify({ mcpServers: { hermione: { command: "node", args: [MCP_SCRIPT] } } }, null, 2);
  const copy = (text: string, what: string) =>
    void navigator.clipboard.writeText(text).then(
      () => toast({ message: `${what} copied.`, tone: "default" }),
      () => toast({ message: "Couldn't copy. Select the text instead.", tone: "default" }),
    );
  return (
    <div className="ai-apps">
      <h3>Use Hermione from AI apps</h3>
      <p className="muted">
        Claude Code, Delta, Antigravity, Cursor and other apps that speak MCP can look things up and make changes here, with their own model. Changes show at once and Undo takes them back. Deleting or archiving still waits for your OK. Needs Node 18 or later.
      </p>
      <div className="ai-apps-row">
        <code>{claude}</code>
        <button type="button" className="button button-sm button-ghost" onClick={() => copy(claude, "Command")}>
          Copy
        </button>
      </div>
      <p className="muted">Other apps: add this to their MCP settings.</p>
      <div className="ai-apps-row">
        <pre>{json}</pre>
        <button type="button" className="button button-sm button-ghost" onClick={() => copy(json, "Settings")}>
          Copy
        </button>
      </div>
    </div>
  );
}

/** What the assistant did lately (D17), and the export for training (D14). */
function RecentActions({ learn }: { learn: boolean }) {
  const [entries, setEntries] = useState<AssistantLogEntry[] | null>(null);
  useEffect(() => {
    void assistantLog().then((result) => setEntries(result.ok ? result.value : []));
  }, []);
  if (!entries) return null;
  const usable = entries.filter((entry) => entry.context && !entry.undone && entry.results.every((result) => result.ok)).length;
  return (
    <div className="recent-actions">
      <h3>Recent actions</h3>
      {entries.length === 0 ? (
        <p className="muted">Nothing yet. Each request the assistant acts on shows here, newest first.</p>
      ) : (
        <ol className="recent-actions-list">
          {entries.slice(0, 20).map((entry) => (
            <li key={entry.id} data-undone={entry.undone ? "true" : undefined}>
              <span className="recent-request">“{entry.request}”</span>
              <span className="muted">
                {new Date(entry.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} in {entry.slug}, {entry.source === "model" ? "by the model" : "built-in"},{" "}
                {entry.undone ? "undone" : `${entry.changes} change${entry.changes === 1 ? "" : "s"}`}
                {entry.results.some((result) => !result.ok) ? ". A step failed." : ""}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="form-actions">
        <TextFileButton
          className="button button-sm button-ghost"
          name="hermione-training.jsonl"
          type="application/x-ndjson"
          make={async () => {
            const result = await exportTrainingData();
            if (!result.ok) throw new Error(result.error);
            if (!result.value) throw new Error(learn ? "No usable examples yet." : "Turn on “Keep examples” first, then use the assistant for a while.");
            return result.value;
          }}
        >
          <Icon name="download" size={13} /> Export training data{usable ? ` (${usable})` : ""}
        </TextFileButton>
        {entries.length ? (
          <button
            type="button"
            className="button button-sm button-ghost"
            onClick={() =>
              void clearAssistantActions().then((result) => {
                if (result.ok) setEntries([]);
              })
            }
          >
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}
