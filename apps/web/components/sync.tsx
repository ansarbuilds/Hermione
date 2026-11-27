"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { inTauri, tauriCommands } from "@hermione/core/tauri";
import { Icon } from "./icons";
import { toast } from "./toaster";

// Sync between your devices (docs/decisions/004-sync.md). It runs in the
// desktop app's Rust side (apps/desktop/src-tauri/src/sync_commands.rs);
// these are its settings screen (E13) and its status line (E8).

type Status = Awaited<ReturnType<typeof tauriCommands.syncStatus>>;
type Device = Awaited<ReturnType<typeof tauriCommands.syncDevices>>[number];

/** Rust answers a failed command with a plain sentence. */
async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

function useSyncStatus(every = 3000) {
  const [status, setStatus] = useState<Status | null>(null);
  const refresh = useCallback(async () => {
    if (!inTauri()) return;
    setStatus(await tauriCommands.syncStatus().catch(() => null));
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, every);
    return () => window.clearInterval(timer);
  }, [refresh, every]);
  return { status, refresh, setStatus };
}

function ago(seconds: number | null | undefined) {
  if (!seconds) return "not yet";
  const gone = Date.now() / 1000 - seconds;
  if (gone < 45) return "just now";
  if (gone < 3600) return `${Math.round(gone / 60)} min ago`;
  if (gone < 86400) return `${Math.round(gone / 3600)} h ago`;
  return new Date(seconds * 1000).toLocaleDateString();
}

/** Where the status line points: the sync settings of the open workspace. */
function settingsHref() {
  const match = typeof window !== "undefined" ? window.location.pathname.match(/^\/w\/([^/]+)/) : null;
  return match ? `/w/${match[1]}/settings?section=sync` : "/";
}

/** E8: the sidebar's "Saved locally", or how sync stands when it's on. */
export function SyncStatusLine() {
  const { status, setStatus } = useSyncStatus();
  const [busy, setBusy] = useState(false);
  if (!status || status.state === "off") {
    return (
      <p className="side-foot">
        <span className="saved-dot" aria-hidden="true" />
        Saved locally
      </p>
    );
  }
  const waiting = status.waiting > 0 ? ` · ${status.waiting} waiting` : "";
  const nearby = status.nearby > 0;
  const [label, tone] =
    busy || status.state === "syncing"
      ? ["Syncing…", "busy"]
      : status.state === "synced"
        ? ["Synced", "ok"]
        : status.state === "offline" && nearby
          ? ["Synced over Wi-Fi", "ok"]
          : status.state === "offline"
            ? [`Offline${waiting}`, "warn"]
          : status.state === "removed"
            ? ["Removed from sync", "bad"]
            : [`Sync error${waiting}`, "bad"];
  const near = nearby
    ? ` Up to date with ${status.nearby === 1 ? "a device" : `${status.nearby} devices`} on this Wi-Fi.`
    : "";
  const title =
    status.state === "offline" && nearby
      ? `The sync server is out of reach.${near} Changes reach it when you're back online.`
      : status.state === "synced"
      ? `Last synced ${ago(status.lastSyncedAt)}.${near} Click to sync now.`
      : status.error
        ? `${status.error} Click to try now.`
        : "Click to sync now.";
  return (
    <span className="side-foot sync-line" data-tone={tone}>
      <button
        type="button"
        className="sync-now"
        title={title}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            setStatus(await call(() => tauriCommands.syncNow()));
          } catch (error) {
            toast({ message: (error as Error).message, tone: "error" });
          } finally {
            setBusy(false);
          }
        }}
      >
        <Icon name="cloud" size={13} />
        <span role="status">{label}</span>
      </button>
      <a className="sync-more" href={settingsHref()} aria-label="Sync settings">
        <Icon name="chevron-right" size={12} />
      </a>
    </span>
  );
}

function Section({ children }: { children: React.ReactNode }) {
  return (
    <section className="settings-section" id="sync" aria-labelledby="sync-title">
      <div className="settings-intro">
        <h2 id="sync-title">Sync</h2>
        <p className="muted">
          Keep this Mac, your other Macs and (soon) your iPhone and iPad in step. Everything is sealed on this device before it leaves, so the sync server stores only what it can&apos;t read. Devices on the same Wi-Fi also sync with each other directly, even without internet.
        </p>
      </div>
      <div className="settings-body">{children}</div>
    </section>
  );
}

/** Three positions out of twelve to ask back, different each time. */
function pickThree() {
  const all = Array.from({ length: 12 }, (_, i) => i);
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all.slice(0, 3).sort((a, b) => a - b);
}

/** Shown once after turning sync on: write the words down, then give three back. */
function Phrase({ words, onDone }: { words: string[]; onDone: () => void }) {
  const [checking, setChecking] = useState(false);
  const asked = useMemo(pickThree, []);
  const [answers, setAnswers] = useState<string[]>(["", "", ""]);
  const right = asked.every((position, i) => answers[i]!.trim().toLowerCase() === words[position]);
  if (!checking) {
    return (
      <div className="sync-card">
        <strong>Your recovery phrase</strong>
        <p className="muted">
          These twelve words are the only way back in if you lose every device. Write them on paper and keep it somewhere safe. Hermione can&apos;t show them again, and nobody can recover them for you.
        </p>
        <ol className="phrase-grid">
          {words.map((word, i) => (
            <li key={i}>
              <span className="muted">{i + 1}</span> {word}
            </li>
          ))}
        </ol>
        <span className="data-actions">
          <button type="button" className="button button-sm" onClick={() => setChecking(true)}>
            I&apos;ve written them down
          </button>
        </span>
      </div>
    );
  }
  return (
    <form
      className="sync-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (right) onDone();
      }}
    >
      <strong>Check you have them</strong>
      <p className="muted">Type these words from your paper.</p>
      <div className="phrase-check">
        {asked.map((position, i) => (
          <label className="field" key={position}>
            <span>Word {position + 1}</span>
            <input
              autoComplete="off"
              spellCheck={false}
              value={answers[i]}
              onChange={(event) => setAnswers((list) => list.map((value, at) => (at === i ? event.target.value : value)))}
            />
          </label>
        ))}
      </div>
      <span className="data-actions">
        <button type="submit" className="button button-sm" disabled={!right}>
          Done
        </button>
        <button type="button" className="button button-sm button-ghost" onClick={() => setChecking(false)}>
          Show the words again
        </button>
      </span>
    </form>
  );
}

function defaultName() {
  return typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent) ? "My Mac" : "My computer";
}

/** Sync is off: start a vault, join one by invite, or come back with the phrase. */
function TurnOn({ onPhrase, onChanged }: { onPhrase: (words: string[]) => void; onChanged: () => void }) {
  const [mode, setMode] = useState<"start" | "join" | "recover">("start");
  const [relay, setRelay] = useState("");
  const [name, setName] = useState(defaultName);
  const [token, setToken] = useState("");
  const [link, setLink] = useState("");
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);

  // Joining: ask every two seconds whether the other device let this one in.
  useEffect(() => {
    if (!code) return;
    const timer = window.setInterval(async () => {
      try {
        if (await call(() => tauriCommands.syncJoinFinish())) {
          window.clearInterval(timer);
          setCode(null);
          toast({ message: "This device joined. Your data arrives in a moment.", tone: "success" });
          onChanged();
        }
      } catch (error) {
        window.clearInterval(timer);
        setCode(null);
        toast({ message: (error as Error).message, tone: "error" });
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [code, onChanged]);

  async function go(run: () => Promise<void>) {
    setBusy(true);
    try {
      await run();
    } catch (error) {
      toast({ message: (error as Error).message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  if (code) {
    return (
      <div className="sync-card">
        <strong>Check the code</strong>
        <p className="muted">The other device should show the same six digits. Confirm there to let this one in.</p>
        <p className="pair-code" aria-live="polite">{code}</p>
        <span className="data-actions">
          <button type="button" className="button button-sm button-ghost" onClick={() => { void tauriCommands.syncJoinCancel(); setCode(null); }}>
            Cancel
          </button>
        </span>
      </div>
    );
  }

  return (
    <div className="sync-card">
      <nav className="compare-pick" aria-label="How to turn on sync">
        <button type="button" className="chip" aria-current={mode === "start" ? "page" : undefined} onClick={() => setMode("start")}>
          Start with this Mac
        </button>
        <button type="button" className="chip" aria-current={mode === "join" ? "page" : undefined} onClick={() => setMode("join")}>
          Join from another device
        </button>
        <button type="button" className="chip" aria-current={mode === "recover" ? "page" : undefined} onClick={() => setMode("recover")}>
          Use your recovery phrase
        </button>
      </nav>
      <form
        className="sync-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (mode === "start")
            void go(async () => {
              const words = await call(() => tauriCommands.syncCreate(relay, name, token || null));
              onPhrase(words);
              onChanged();
            });
          else if (mode === "join") void go(async () => setCode(await call(() => tauriCommands.syncJoin(link, name))));
          else
            void go(async () => {
              await call(() => tauriCommands.syncRecover(relay, phrase, name));
              toast({ message: "This device joined. Your data arrives in a moment.", tone: "success" });
              onChanged();
            });
        }}
      >
        {mode === "start" ? (
          <p className="muted">Your projects here become the start. Other devices join this Mac afterwards.</p>
        ) : (
          <p className="muted">
            This device takes the other devices&apos; projects in place of its own. A backup of what&apos;s here now is kept in Settings → Your data.
          </p>
        )}
        {mode === "join" ? (
          <label className="field field-wide">
            <span>Invite link</span>
            <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="hermione://pair?…" required spellCheck={false} />
            <small className="muted">On a device that already syncs: Settings → Sync → Add a device, then copy the link.</small>
          </label>
        ) : (
          <label className="field field-wide">
            <span>Sync server</span>
            <input value={relay} onChange={(event) => setRelay(event.target.value)} placeholder="https://relay.example.com" inputMode="url" required spellCheck={false} />
            <small className="muted">Hermione&apos;s own server, or one you run yourself (docs/relay.md).</small>
          </label>
        )}
        {mode === "recover" ? (
          <label className="field field-wide">
            <span>Recovery phrase</span>
            <textarea rows={2} value={phrase} onChange={(event) => setPhrase(event.target.value)} placeholder="twelve words, in order" required spellCheck={false} autoComplete="off" />
          </label>
        ) : null}
        {mode === "start" ? (
          <label className="field">
            <span>Server access code (if it has one)</span>
            <input value={token} onChange={(event) => setToken(event.target.value)} spellCheck={false} autoComplete="off" />
          </label>
        ) : null}
        <label className="field">
          <span>This device&apos;s name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={60} />
        </label>
        <span className="data-actions">
          <button type="submit" className="button button-sm" disabled={busy}>
            {busy ? "Working…" : mode === "start" ? "Turn on sync" : "Join"}
          </button>
        </span>
      </form>
    </div>
  );
}

/** Sync is on: add a device by QR code and code check. */
function AddDevice({ onAdded }: { onAdded: () => void }) {
  const [invite, setInvite] = useState<{ link: string; qrSvg: string; expires: number } | null>(null);
  const [answer, setAnswer] = useState<{ name: string; code: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const qr = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!invite || answer) return;
    const timer = window.setInterval(async () => {
      if (Date.now() / 1000 > invite.expires) {
        window.clearInterval(timer);
        setInvite(null);
        toast("The invite ran out. Make a new one when the other device is ready.");
        return;
      }
      const got = await tauriCommands.syncInviteAnswer().catch(() => null);
      if (got) setAnswer(got);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [invite, answer]);

  useEffect(() => {
    // The QR code is an SVG drawn by the Rust side from the invite link; nothing in it comes from elsewhere.
    if (qr.current && invite) qr.current.innerHTML = invite.qrSvg;
  }, [invite]);

  const reset = () => {
    setInvite(null);
    setAnswer(null);
    void tauriCommands.syncInviteCancel().catch(() => {});
  };

  if (!invite) {
    return (
      <button
        type="button"
        className="button button-sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const made = await call(() => tauriCommands.syncInvite());
            setInvite({ link: made.link, qrSvg: made.qrSvg, expires: made.expires ?? 0 });
          } catch (error) {
            toast({ message: (error as Error).message, tone: "error" });
          } finally {
            setBusy(false);
          }
        }}
      >
        <Icon name="plus" size={14} /> Add a device
      </button>
    );
  }
  if (answer) {
    return (
      <div className="sync-card">
        <strong>Is this {answer.name}?</strong>
        <p className="muted">Check it shows the same code. Only confirm if it does.</p>
        <p className="pair-code">{answer.code}</p>
        <span className="data-actions">
          <button
            type="button"
            className="button button-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await call(() => tauriCommands.syncInviteConfirm());
                toast({ message: `${answer.name} can now sync.`, tone: "success" });
                setInvite(null);
                setAnswer(null);
                onAdded();
              } catch (error) {
                toast({ message: (error as Error).message, tone: "error" });
              } finally {
                setBusy(false);
              }
            }}
          >
            The codes match
          </button>
          <button type="button" className="button button-sm button-ghost" onClick={reset}>
            They don&apos;t, cancel
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="sync-card pair-card">
      <div className="pair-qr" ref={qr} role="img" aria-label="QR code for the invite" />
      <div>
        <strong>Scan this on the new device</strong>
        <p className="muted">Or, on another Mac, paste the link in Settings → Sync → Join from another device. It works for five minutes, once.</p>
        <span className="data-actions">
          <button
            type="button"
            className="button button-sm button-ghost"
            onClick={async () => {
              await navigator.clipboard.writeText(invite.link).catch(() => {});
              toast("Invite link copied.");
            }}
          >
            Copy the link
          </button>
          <button type="button" className="button button-sm button-ghost" onClick={reset}>
            Cancel
          </button>
        </span>
        <p className="muted" aria-live="polite">
          Waiting for the other device…
        </p>
      </div>
    </div>
  );
}

function Devices({ version }: { version: number }) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setDevices(await call(() => tauriCommands.syncDevices()));
      setError(null);
    } catch (failed) {
      setError((failed as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, version]);
  if (error) return <p className="muted">Couldn&apos;t list devices: {error}</p>;
  if (!devices) return <p className="muted">Listing devices…</p>;
  return (
    <ul className="device-list" aria-label="Devices in sync">
      {devices.map((device) => (
        <li key={device.id} data-removed={device.removed || undefined}>
          <Icon name="hard-drive" size={16} />
          <span>
            <strong>{device.name}</strong>
            {device.thisDevice ? <span className="muted"> · this device</span> : null}
            <span className="muted">
              {device.removed ? "Removed" : `Added ${new Date((device.addedAt ?? 0) * 1000).toLocaleDateString()} · last seen ${ago(device.lastSeenAt)}`}
            </span>
          </span>
          {!device.thisDevice && !device.removed ? (
            removing === device.id ? (
              <span className="confirm">
                <span className="muted">It loses access, and everything written after gets a new key.</span>
                <button
                  type="button"
                  className="button button-sm button-danger"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await call(() => tauriCommands.syncRemoveDevice(device.id));
                      toast({ message: `${device.name} was removed.`, tone: "success" });
                      setRemoving(null);
                      await load();
                    } catch (failed) {
                      toast({ message: (failed as Error).message, tone: "error" });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Remove
                </button>
                <button type="button" className="button button-sm button-ghost" onClick={() => setRemoving(null)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className="button button-sm button-ghost" onClick={() => setRemoving(device.id)}>
                Remove…
              </button>
            )
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** E13: Settings → Sync. */
export function SyncSettings() {
  const { status, refresh } = useSyncStatus(4000);
  const [words, setWords] = useState<string[] | null>(null);
  const [version, setVersion] = useState(0);
  const [confirmOff, setConfirmOff] = useState(false);
  const changed = useCallback(() => {
    void refresh();
    setVersion((n) => n + 1);
  }, [refresh]);

  if (!inTauri()) {
    return (
      <Section>
        <p className="muted">Sync runs in the Hermione desktop app. In a browser tab, your data stays in this browser; export it from Settings → Your data to move it.</p>
      </Section>
    );
  }
  if (!status) return <Section><p className="muted">Checking sync…</p></Section>;
  if (words) {
    return (
      <Section>
        <Phrase words={words} onDone={() => setWords(null)} />
      </Section>
    );
  }
  if (status.state === "off") {
    return (
      <Section>
        <TurnOn onPhrase={setWords} onChanged={changed} />
      </Section>
    );
  }
  return (
    <Section>
      <div className="data-grid">
        <div className="data-card">
          <Icon name="cloud" size={18} />
          <strong>
            {status.state === "synced" ? "Synced" : status.state === "syncing" ? "Syncing…" : status.state === "offline" ? "Offline" : status.state === "removed" ? "Removed from sync" : "Sync has a problem"}
          </strong>
          <span className="muted">
            {status.state === "offline" && status.waiting > 0 ? `${status.waiting} changes wait here and go when the server answers. ` : ""}
            {status.error && status.state !== "synced" ? `${status.error} ` : ""}
            Last synced {ago(status.lastSyncedAt)}.
          </span>
          <span className="muted">
            {status.deviceName} · {status.relay}
          </span>
          <span className="data-actions">
            <button
              type="button"
              className="button button-sm button-ghost"
              onClick={async () => {
                await tauriCommands.syncNow().catch(() => null);
                changed();
              }}
            >
              Sync now
            </button>
          </span>
        </div>
        {status.conflicts > 0 ? (
          <div className="data-card">
            <Icon name="history" size={18} />
            <strong>A page was written on two devices at once</strong>
            <span className="muted">Both changes are in it, and each side is kept in the page&apos;s history to compare.</span>
          </div>
        ) : null}
      </div>
      <h3 className="settings-subtitle">Devices</h3>
      {status.state !== "removed" ? <AddDevice onAdded={changed} /> : null}
      {status.state !== "removed" ? <Devices version={version} /> : null}
      <h3 className="settings-subtitle">Stop syncing</h3>
      {confirmOff ? (
        <span className="confirm">
          <span className="muted">This Mac keeps its data as it is now and stops syncing. Your other devices carry on.</span>
          <button
            type="button"
            className="button button-sm button-danger"
            onClick={async () => {
              try {
                await call(() => tauriCommands.syncOff());
                setConfirmOff(false);
                changed();
              } catch (error) {
                toast({ message: (error as Error).message, tone: "error" });
              }
            }}
          >
            Turn sync off
          </button>
          <button type="button" className="button button-sm button-ghost" onClick={() => setConfirmOff(false)}>
            Keep syncing
          </button>
        </span>
      ) : (
        <button type="button" className="button button-sm button-ghost" onClick={() => setConfirmOff(true)}>
          Turn sync off on this device…
        </button>
      )}
    </Section>
  );
}
