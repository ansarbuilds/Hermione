"use client";

import { useEffect, useState } from "react";
import { deleteHermioneModel, downloadHermioneModel, hermioneModel, setAssistantConfig, startHermioneModel, testAssistant } from "@/app/assistant-actions";
import type { AssistantConfig, WebConfig } from "@/lib/local-store";
import type { ModelState } from "@/lib/models";
import type { Feature } from "@/lib/plans";
import { Icon } from "./icons";
import { ProBadge } from "./plan-settings";
import { toast } from "./toaster";
import { useAction } from "./use-action";

const defaultWeb: WebConfig = { enabled: false, engine: "searxng", searxngUrl: "http://127.0.0.1:8888", braveKey: "" };
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(bytes > 1e10 ? 0 : 1)} GB`;

export function AssistantSettings({ initial, features, model: initialModel }: { initial: AssistantConfig; features: Feature[]; model: ModelState }) {
  const { run } = useAction();
  const [config, setConfig] = useState<AssistantConfig>({ ...initial, web: { ...defaultWeb, ...(initial.web ?? {}) } });
  const [status, setStatus] = useState<string | null>(null);
  const [model, setModel] = useState(initialModel);
  const hasAi = features.includes("hermione_ai");
  const hasWeb = features.includes("hermione_web");
  const web = config.web ?? defaultWeb;
  const downloading = Boolean(model.download && !model.download.error);

  // Poll while a download runs.
  useEffect(() => {
    if (!downloading) return;
    const timer = setInterval(async () => setModel(await hermioneModel()), 800);
    return () => clearInterval(timer);
  }, [downloading]);

  const choice = (provider: AssistantConfig["provider"], icon: "zap" | "sparkles" | "hard-drive", title: string, detail: string, pro = false) => (
    <button
      type="button"
      role="radio"
      aria-checked={config.provider === provider}
      className="choice"
      onClick={() => {
        if (pro && !hasAi) {
          document.getElementById("plan")?.scrollIntoView({ behavior: "smooth", block: "start" });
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

        {config.provider === "hermione" ? (
          <div className="model-card">
            <div className="model-card-head">
              <div>
                <strong>{model.model.name}</strong>
                <p className="muted">
                  {model.model.detail} · {gb(model.model.size)} · {model.model.license}
                </p>
              </div>
              {model.installed ? (
                <span className="chip chip-ok">
                  <Icon name="check" size={12} /> Downloaded
                </span>
              ) : null}
            </div>
            {downloading && model.download ? (
              <div className="model-progress" role="progressbar" aria-label="Downloading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((model.download.received / Math.max(1, model.download.total)) * 100)}>
                <span style={{ width: `${(model.download.received / Math.max(1, model.download.total)) * 100}%` }} />
                <em>
                  {gb(model.download.received)} of {gb(model.download.total)}
                </em>
              </div>
            ) : null}
            {model.download?.error ? <p className="tier-warn">{model.download.error}</p> : null}
            {!model.runtime ? (
              <p className="muted key-preview">
                Needs llama.cpp to run: <code>brew install llama.cpp</code>
              </p>
            ) : null}
            <div className="form-actions">
              {!model.installed ? (
                <button
                  type="button"
                  className="button button-sm"
                  disabled={downloading}
                  onClick={async () => {
                    await run(() => downloadHermioneModel());
                    setModel(await hermioneModel());
                  }}
                >
                  <Icon name="download" size={14} /> {downloading ? "Downloading…" : `Download model (${gb(model.model.size)})`}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="button button-sm button-ghost"
                    onClick={async () => {
                      setStatus("Starting the model…");
                      const result = await startHermioneModel();
                      setStatus(result.ok ? "Ready. Hermione AI is running on this Mac." : result.error);
                      setModel(await hermioneModel());
                    }}
                  >
                    Test it
                  </button>
                  <button
                    type="button"
                    className="button button-sm button-ghost"
                    onClick={async () => {
                      if (!window.confirm("Delete the downloaded model? You can download it again any time.")) return;
                      await run(() => deleteHermioneModel(), "Model deleted.");
                      setModel(await hermioneModel());
                    }}
                  >
                    Delete model
                  </button>
                </>
              )}
              {status ? <span className="muted">{status}</span> : null}
            </div>
          </div>
        ) : null}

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
              llama.cpp: <code>llama-server -m hermione.gguf --jinja --port 8080</code> · Ollama: address <code>http://127.0.0.1:11434</code>, model <code>hermione</code>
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
                    document.getElementById("plan")?.scrollIntoView({ behavior: "smooth", block: "start" });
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
                  “What changed in React 19.3?” · “Find the Stripe docs for refunds”. Only the search words leave this Mac, never your projects. Every answer lists its sources.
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

        <div className="form-actions">
          <button
            type="button"
            className="button button-sm"
            onClick={() => void run(() => setAssistantConfig(config), "Assistant settings saved.")}
          >
            Save
          </button>
        </div>
      </div>
    </section>
  );
}
