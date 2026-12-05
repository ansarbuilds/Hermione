"use client";

import { useEffect, useState } from "react";
import { isIosTauri, tauriCommands } from "@hermione/core/tauri";
import { cancelHermioneModel, deleteHermioneModel, downloadHermioneModel, hermioneModels, pauseHermioneModel, startHermioneModel } from "@/app/assistant-actions";
import type { ModelEntry, ModelsView } from "@/lib/models";
import { Icon } from "./icons";
import { useAction } from "./use-action";

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

/** Hermione's own models: pick one, download (pause, resume, cancel), test, delete. */
export function ModelManager({ initial, selected, onSelect }: { initial: ModelsView; selected?: string; onSelect: (id: string) => void }) {
  const { run } = useAction();
  const [view, setView] = useState(initial);
  const [status, setStatus] = useState<string | null>(null);
  const [iosFoundation, setIosFoundation] = useState<{ checked: boolean; available: boolean; error: string | null }>({
    checked: false,
    available: false,
    error: null,
  });

  useEffect(() => {
    if (!isIosTauri()) return;
    void tauriCommands
      .iosFoundationStatus()
      .then((res) => setIosFoundation({ checked: true, available: res.available, error: res.error }))
      .catch(() => setIosFoundation({ checked: true, available: false, error: null }));
  }, []);
  const active = selected && view.models.some((entry) => entry.model.id === selected) ? selected : (view.models.find((entry) => entry.installed)?.model.id ?? view.models.find((entry) => entry.model.recommended && entry.fits)?.model.id ?? view.models[0]?.model.id);
  const busy = view.models.some((entry) => entry.download && !entry.download.paused && !entry.download.error);

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(async () => setView(await hermioneModels()), 800);
    return () => clearInterval(timer);
  }, [busy]);

  const refresh = async () => setView(await hermioneModels());
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    await run(fn as () => Promise<{ ok: boolean }>, done);
    await refresh();
  };

  if (view.unavailable) {
    return (
      <div className="model-card">
        <strong>Hermione&apos;s models</strong>
        <p className="muted">{view.unavailable}</p>
      </div>
    );
  }

  return (
    <div className="model-card">
      <div className="model-card-head">
        <div>
          <strong>Hermione&apos;s models</strong>
          <p className="muted">
            This Mac: {view.memoryGb} GB memory{view.freeDiskGb !== null ? `, ${view.freeDiskGb} GB free` : ""}
            {view.server.running && view.server.memoryMb ? `. The model is using ${(view.server.memoryMb / 1024).toFixed(1)} GB` : ""}
          </p>
        </div>
        <button type="button" className="text-button" onClick={async () => setView(await hermioneModels(true))}>
          Check for new models
        </button>
      </div>

      <div className="model-list" role="radiogroup" aria-label="Model to use">
        {view.models.map((entry) => (
          <ModelRow
            key={entry.model.id}
            entry={entry}
            active={entry.model.id === active}
            running={view.server.running && view.server.modelId === entry.model.id}
            onSelect={() => onSelect(entry.model.id)}
            onDownload={() => act(() => downloadHermioneModel(entry.model.id))}
            onPause={() => act(() => pauseHermioneModel(entry.model.id))}
            onCancel={() => act(() => cancelHermioneModel(entry.model.id))}
            onDelete={() => {
              if (window.confirm(`Delete ${entry.model.name}? You can download it again any time.`)) void act(() => deleteHermioneModel(entry.model.id), "Model deleted.");
            }}
            onTest={async () => {
              setStatus(`Starting ${entry.model.name}…`);
              const result = await startHermioneModel(entry.model.id);
              setStatus(result.ok ? `Ready: ${entry.model.name} is running on this Mac.` : result.error);
              await refresh();
            }}
          />
        ))}
      </div>

      {!view.runtime ? (
        iosFoundation.checked ? (
          <p className="muted key-preview">
            {iosFoundation.available
              ? "On-device Apple Foundation Model is active on this iPad/iPhone — your assistant runs locally with zero cloud calls."
              : iosFoundation.error ?? "Turn on Apple Intelligence in Settings to run Hermione's on-device model on this iPad/iPhone."}
          </p>
        ) : (
          <p className="muted key-preview">
            This copy of Hermione doesn&apos;t include the local model server. Run <code>llama-server</code> on your Mac, or open Hermione on macOS to download models directly.
          </p>
        )
      ) : null}
      {view.server.error ? <p className="tier-warn">{view.server.error}</p> : null}
      {status ? (
        <p className="muted" role="status">
          {status}
        </p>
      ) : null}
    </div>
  );
}

function ModelRow({
  entry,
  active,
  running,
  onSelect,
  onDownload,
  onPause,
  onCancel,
  onDelete,
  onTest,
}: {
  entry: ModelEntry;
  active: boolean;
  running: boolean;
  onSelect: () => void;
  onDownload: () => void;
  onPause: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onTest: () => void;
}) {
  const { model, installed, fits, download } = entry;
  const downloading = Boolean(download && !download.paused && !download.error);
  const percent = download ? Math.min(100, Math.round((download.received / Math.max(1, download.total)) * 100)) : 0;
  return (
    <div className={`model-row${active ? " is-active" : ""}`}>
      <label className="model-row-pick">
        <input type="radio" name="hermione-model" checked={active} disabled={!fits} onChange={onSelect} />
        <span>
          <strong>
            {model.name}
            {model.kind === "ai-web" ? (
              <span className="chip chip-soon">
                <Icon name="globe" size={11} /> Web
              </span>
            ) : null}
            {model.recommended && fits ? <span className="chip chip-soon">Recommended</span> : null}
            {running ? <span className="chip chip-ok">Running</span> : installed ? <span className="chip chip-ok">Downloaded</span> : null}
          </strong>
          <span className="muted">
            {model.detail}. {gb(model.size)}, needs {model.minMemoryGb} GB memory, {model.license} licence.
          </span>
          {!fits ? <span className="tier-warn">Too big for this Mac&apos;s memory.</span> : null}
        </span>
      </label>

      {download && !installed ? (
        <div className="model-progress" role="progressbar" aria-label={`Downloading ${model.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span style={{ width: `${percent}%` }} />
          <em>
            {download.error ? download.error : `${gb(download.received)} of ${gb(download.total)}${download.paused ? ", paused" : ""}`}
          </em>
        </div>
      ) : null}

      <div className="form-actions">
        {installed ? (
          <>
            <button type="button" className="button button-sm button-ghost" onClick={onTest}>
              {running ? "Test again" : "Test it"}
            </button>
            <button type="button" className="button button-sm button-ghost" onClick={onDelete}>
              Delete
            </button>
          </>
        ) : downloading ? (
          <>
            <button type="button" className="button button-sm button-ghost" onClick={onPause}>
              Pause
            </button>
            <button type="button" className="button button-sm button-ghost" onClick={onCancel}>
              Cancel
            </button>
          </>
        ) : download ? (
          <>
            <button type="button" className="button button-sm" disabled={!fits} onClick={onDownload}>
              <Icon name="download" size={14} /> Resume
            </button>
            <button type="button" className="button button-sm button-ghost" onClick={onCancel}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="button button-sm" disabled={!fits} onClick={onDownload}>
            <Icon name="download" size={14} /> Download model ({gb(model.size)})
          </button>
        )}
      </div>
    </div>
  );
}
