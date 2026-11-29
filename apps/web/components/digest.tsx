"use client";

import { inTauri, tauriCommands } from "@hermione/core/tauri";
import { localDay } from "@hermione/core";
import { useEffect, useState } from "react";
import { digestDue, readDigest, writeDigest, type DigestSetting } from "@/lib/digest";
import { toast } from "./toaster";

async function show(title: string, body: string): Promise<boolean> {
  if (inTauri()) {
    await tauriCommands.notifyDigest(title, body);
    return true;
  }
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  new Notification(title, { body });
  return true;
}

/**
 * Sends the daily digest (C43) when it's switched on: once a day, after the
 * chosen hour, while Hermione is open. Checks every ten minutes.
 */
export function DigestRunner({ title, body }: { title: string | null; body: string | null }) {
  useEffect(() => {
    if (location.pathname.startsWith("/capture")) return;
    async function check() {
      const setting = readDigest();
      if (!digestDue(setting)) return;
      // Nothing to say is still today's digest: don't send one later in the day.
      if (title && body && !(await show(title, body))) return;
      writeDigest({ ...setting, lastSent: localDay() });
    }
    const run = () => void check().catch(() => undefined);
    const first = window.setTimeout(run, 5_000);
    const every = window.setInterval(run, 10 * 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [title, body]);
  return null;
}

/** The switch and the hour for the daily digest (C43). Kept on this device. */
export function DigestSettings({ preview }: { preview: { title: string; body: string } | null }) {
  const [setting, setSetting] = useState<DigestSetting>({ on: false, hour: 9 });
  useEffect(() => setSetting(readDigest()), []);

  function save(next: DigestSetting) {
    setSetting(next);
    writeDigest(next);
  }

  async function turnOn(on: boolean) {
    if (on && !inTauri() && typeof Notification !== "undefined" && Notification.permission !== "granted") {
      const answer = await Notification.requestPermission();
      if (answer !== "granted") {
        toast({ message: "Notifications are blocked for this site, so the digest can't be shown. Allow them in the browser's site settings.", tone: "error" });
        return;
      }
    }
    // Turning it on after the hour waits for tomorrow, so it doesn't fire at once.
    save({ ...setting, on, ...(on && new Date().getHours() >= setting.hour ? { lastSent: localDay() } : {}) });
  }

  return (
    <div className="group-block digest-settings">
      <div className="group">
        <div className="row">
          <span id="digest-on">Send me a daily digest</span>
          <button type="button" className="switch" role="switch" aria-checked={setting.on} aria-labelledby="digest-on" onClick={() => void turnOn(!setting.on)} />
        </div>
        {setting.on ? (
          <label className="row digest-hour">
            <span>Send at</span>
            <select value={setting.hour} onChange={(event) => save({ ...setting, hour: Number(event.target.value) })} aria-label="Digest time">
              {Array.from({ length: 24 }, (_, hour) => (
                <option key={hour} value={hour}>
                  {new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: "numeric" })}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <p className="group-foot digest-preview">
        {preview ? (
          <>
            Today it would say: <strong>{preview.body}</strong>
          </>
        ) : (
          "Nothing to report today, so today's digest would be skipped."
        )}{" "}
        It's worked out on this device and shown as a notification; nothing is sent anywhere.
      </p>
    </div>
  );
}
