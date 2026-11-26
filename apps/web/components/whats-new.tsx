"use client";

import { useEffect, useRef, useState } from "react";
import { type Release, releasesBetween } from "@/lib/changelog";
import { Icon } from "./icons";

const seenKey = "hermione-seen-version";

/** After an update, show what changed once. A fresh install just remembers the version. */
export function WhatsNew({ version }: { version: string | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [releases, setReleases] = useState<Release[]>([]);

  useEffect(() => {
    if (!version) return;
    let seen: string | null = null;
    try {
      seen = localStorage.getItem(seenKey);
      localStorage.setItem(seenKey, version);
    } catch {
      return;
    }
    if (!seen || seen === version) return;
    const fresh = releasesBetween(seen, version);
    if (fresh.length) setReleases(fresh);
  }, [version]);

  useEffect(() => {
    if (releases.length && !ref.current?.open) ref.current?.showModal();
  }, [releases]);

  if (!releases.length) return null;
  return (
    <dialog ref={ref} className="whats-new" aria-labelledby="whats-new-title" onClose={() => setReleases([])}>
      <header>
        <span className="tour-icon" aria-hidden="true">
          <Icon name="sparkles" size={18} />
        </span>
        <div>
          <h2 id="whats-new-title">What&apos;s new in Hermione {version}</h2>
          <p className="muted">Your projects are just as you left them.</p>
        </div>
      </header>
      {releases.map((release) => (
        <section key={release.version}>
          {releases.length > 1 ? <h3>{release.version}</h3> : null}
          <ul>
            {release.items.map((item) => (
              <li key={item.title}>
                <strong>{item.title}</strong>
                <span>{item.body}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <form method="dialog" className="form-actions">
        <button className="button" autoFocus>
          Continue
        </button>
      </form>
    </dialog>
  );
}
