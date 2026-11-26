"use client";

import { useEffect, useState } from "react";
import { Icon } from "./icons";

const accents = [
  { id: "blue", label: "Blue" },
  { id: "violet", label: "Violet" },
  { id: "teal", label: "Teal" },
  { id: "orange", label: "Orange" },
] as const;

const themes = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
] as const;

const fonts = [
  { id: "inter", label: "Inter" },
  { id: "plex", label: "Plex" },
  { id: "system", label: "System" },
  { id: "mono", label: "Mono" },
] as const;

type Accent = (typeof accents)[number]["id"];
type Theme = (typeof themes)[number]["id"];
type Font = (typeof fonts)[number]["id"];

type Appearance = { theme: Theme; accent: Accent; font: Font };

const storageKey = "hermione-appearance-v2";
const fallback: Appearance = { theme: "light", accent: "blue", font: "inter" };

// The server renders the chosen attributes on <html>. Read them only after
// mount; calling document during render crashes the server pass.
function rendered(): Appearance {
  if (typeof document === "undefined") return fallback;
  const root = document.documentElement;
  const theme = themes.find((item) => item.id === root.dataset.theme)?.id ?? fallback.theme;
  const accent = accents.find((item) => item.id === root.dataset.accent)?.id ?? fallback.accent;
  const font = fonts.find((item) => item.id === root.dataset.font)?.id ?? fallback.font;
  return { theme, accent, font };
}

function readAppearance(): Appearance {
  const fallback = rendered();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<Appearance>;
    return {
      theme: themes.some((item) => item.id === saved.theme) ? saved.theme! : fallback.theme,
      accent: accents.some((item) => item.id === saved.accent) ? saved.accent! : fallback.accent,
      font: fonts.some((item) => item.id === saved.font) ? saved.font! : fallback.font,
    };
  } catch {
    return fallback;
  }
}

function applyAppearance(next: Appearance) {
  const root = document.documentElement;
  root.dataset.theme = next.theme;
  root.dataset.accent = next.accent;
  root.dataset.font = next.font;
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private mode; the change still applies.
  }
}

export function AppearanceControl() {
  const [appearance, setAppearance] = useState<Appearance | null>(null);

  useEffect(() => {
    const saved = readAppearance();
    setAppearance(saved);
    applyAppearance(saved);
  }, []);

  useEffect(() => {
    const onToggle = () => {
      const current = readAppearance();
      const dark = document.documentElement.dataset.theme === "dark";
      const next = { ...current, theme: (dark ? "light" : "dark") as Theme };
      setAppearance(next);
      applyAppearance(next);
    };
    window.addEventListener("hermione:toggle-theme", onToggle);
    return () => window.removeEventListener("hermione:toggle-theme", onToggle);
  }, []);

  function update(patch: Partial<Appearance>) {
    const next = { ...(appearance ?? rendered()), ...patch };
    setAppearance(next);
    applyAppearance(next);
  }

  const pressed = appearance ?? fallback;

  return (
    <details className="appearance">
      <summary>
        <span className="appearance-summary">
          <Icon name="palette" size={15} />
          Appearance
        </span>
      </summary>
      <div className="appearance-group">
        <span id="appearance-theme">Theme</span>
        <div className="appearance-choices" role="group" aria-labelledby="appearance-theme">
          {themes.map((theme) => (
            <button
              key={theme.id}
              type="button"
              aria-pressed={pressed.theme === theme.id}
              onClick={() => update({ theme: theme.id })}
            >
              <Icon name={theme.id === "light" ? "sun" : "moon"} size={13} />
              {theme.label}
            </button>
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span id="appearance-color">Color</span>
        <div className="appearance-swatches" role="group" aria-labelledby="appearance-color">
          {accents.map((accent) => (
            <button
              key={accent.id}
              type="button"
              className="swatch"
              data-accent={accent.id}
              aria-label={accent.label}
              aria-pressed={pressed.accent === accent.id}
              onClick={() => update({ accent: accent.id })}
            />
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span id="appearance-type">Type</span>
        <div className="appearance-choices" role="group" aria-labelledby="appearance-type">
          {fonts.map((font) => (
            <button
              key={font.id}
              type="button"
              aria-pressed={pressed.font === font.id}
              onClick={() => update({ font: font.id })}
            >
              {font.label}
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}
