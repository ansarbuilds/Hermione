"use client";

import { useState } from "react";
import { setAssistantConfig, testAssistant } from "@/app/assistant-actions";
import type { AssistantConfig } from "@/lib/local-store";
import { Icon } from "./icons";
import { toast } from "./toaster";
import { useAction } from "./use-action";

export function AssistantSettings({ initial }: { initial: AssistantConfig }) {
  const { run } = useAction();
  const [config, setConfig] = useState(initial);
  const [status, setStatus] = useState<string | null>(null);
  return (
    <section className="settings-section" id="assistant" aria-labelledby="assistant-title">
      <div className="settings-intro">
        <h2 id="assistant-title">Assistant</h2>
        <p className="muted">
          Press ⌘J to ask Hermione to do things. The built-in engine handles common requests on its own. Connect a model you run on this machine (llama.cpp, Ollama, LM Studio) and it takes over the rest. Nothing goes to the internet.
        </p>
      </div>
      <div className="settings-body">
        <div className="provider-choice" role="radiogroup" aria-label="Assistant engine">
          <button type="button" role="radio" aria-checked={config.provider === "builtin"} className="choice" onClick={() => setConfig({ ...config, provider: "builtin" })}>
            <strong><Icon name="zap" size={15} /> Built-in</strong>
            <span className="muted">Fast and offline. Understands everyday commands.</span>
          </button>
          <button type="button" role="radio" aria-checked={config.provider === "local"} className="choice" onClick={() => setConfig({ ...config, provider: "local" })}>
            <strong><Icon name="sparkles" size={15} /> Your model</strong>
            <span className="muted">Built-in first, then your local model for everything else.</span>
          </button>
        </div>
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
        <div className="form-actions">
          <button
            type="button"
            className="button button-sm"
            onClick={async () => {
              const result = await run(() => setAssistantConfig(config), "Assistant settings saved.");
              if (!result) toast({ message: "Couldn't save.", tone: "error" });
            }}
          >
            Save
          </button>
        </div>
      </div>
    </section>
  );
}
