"use client";

import { useEffect, useState } from "react";
import { keyLabel, keymap, keyProblem, normalizeKeys, savedKeymap, saveKeymap } from "@/lib/keymap";
import { Icon } from "./icons";

/** Change the single-key shortcuts and "G then …" chords (C41). Kept on this device. */
export function KeyboardSettings() {
  const [map, setMap] = useState(() => keymap({}));
  const [recording, setRecording] = useState<string | null>(null);
  const [typed, setTyped] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const load = () => setMap(keymap());
    load();
    window.addEventListener("hermione:keymap", load);
    return () => window.removeEventListener("hermione:keymap", load);
  }, []);

  function store(id: string, keys: string | null) {
    const saved = savedKeymap();
    const defaults = keymap({}).find((item) => item.id === id)!;
    if (keys === null || normalizeKeys(keys) === defaults.keys) delete saved[id];
    else saved[id] = normalizeKeys(keys);
    saveKeymap(saved);
    setRecording(null);
    setTyped([]);
    setProblem(null);
  }

  // While recording, the next one or two keys become the binding: Enter keeps them, Escape cancels.
  function onRecordKey(event: React.KeyboardEvent, id: string) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setRecording(null);
      setTyped([]);
      setProblem(null);
      return;
    }
    if (event.key === "Enter") {
      if (!typed.length) return;
      const issue = keyProblem(id, typed.join(" "), map);
      if (issue) return setProblem(issue);
      store(id, typed.join(" "));
      return;
    }
    if (event.key === "Backspace") {
      setTyped((keys) => keys.slice(0, -1));
      setProblem(null);
      return;
    }
    if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return;
    const next = [...typed, event.key.toLowerCase()].slice(-2);
    setTyped(next);
    setProblem(keyProblem(id, next.join(" "), map));
  }

  const customised = map.some((item) => item.custom);
  return (
    <div className="keyboard-settings">
      {(["Go to", "Anywhere"] as const).map((group) => (
        <div key={group} className="settings-form keymap-list">
          <h3>{group}</h3>
          <ul>
            {map
              .filter((item) => item.group === group)
              .map((item) => (
                <li key={item.id}>
                  <span>{item.label}</span>
                  {recording === item.id ? (
                    <span className="keymap-record">
                      <button
                        type="button"
                        className="keymap-input"
                        autoFocus
                        onKeyDown={(event) => onRecordKey(event, item.id)}
                        onBlur={() => {
                          setRecording(null);
                          setTyped([]);
                          setProblem(null);
                        }}
                        aria-label={`New keys for ${item.label}. Type one or two keys, then press Enter. Escape cancels.`}
                        aria-describedby={problem ? `keymap-problem-${item.id}` : undefined}
                      >
                        {typed.length ? keyLabel(typed.join(" ")) : "Type the keys…"}
                      </button>
                      {problem ? (
                        <span className="keymap-problem" id={`keymap-problem-${item.id}`} role="alert">
                          {problem}
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="keymap-keys">
                      {item.keys ? (
                        item.keys.split(" ").map((key, i) => (
                          <span key={i}>
                            {i ? <span className="muted"> then </span> : null}
                            <kbd>{key.length === 1 ? key.toUpperCase() : key}</kbd>
                          </span>
                        ))
                      ) : (
                        <span className="muted">Off</span>
                      )}
                    </span>
                  )}
                  <span className="keymap-actions">
                    <button type="button" className="text-button" onClick={() => setRecording(item.id)} aria-label={`Change the keys for ${item.label}`}>
                      Change
                    </button>
                    {item.keys ? (
                      <button type="button" className="text-button" onClick={() => store(item.id, "")} aria-label={`Turn off the keys for ${item.label}`}>
                        Turn off
                      </button>
                    ) : null}
                    {item.custom ? (
                      <button type="button" className="text-button" onClick={() => store(item.id, null)} aria-label={`Put back the usual keys for ${item.label}`}>
                        Reset
                      </button>
                    ) : null}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {customised ? (
        <button type="button" className="button button-sm button-ghost" onClick={() => saveKeymap({})}>
          <Icon name="history" size={14} /> Put every shortcut back
        </button>
      ) : null}
    </div>
  );
}
