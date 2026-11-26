"use client";

import { useEffect, useState } from "react";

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
const fallback: Appearance = { theme: "light", accent: "blue", font: "plex" };

function readAppearance(): Appearance {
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
  localStorage.setItem(storageKey, JSON.stringify(next));
}

export function AppearanceControl() {
  const [appearance, setAppearance] = useState<Appearance>(fallback);

  useEffect(() => {
    const saved = readAppearance();
    setAppearance(saved);
    applyAppearance(saved);
  }, []);

  function update(patch: Partial<Appearance>) {
    const next = { ...appearance, ...patch };
    setAppearance(next);
    applyAppearance(next);
  }

  return (
    <details className="appearance">
      <summary>Appearance</summary>
      <div className="appearance-group">
        <span>Theme</span>
        <div className="appearance-choices">
          {themes.map((theme) => (
            <button
              key={theme.id}
              type="button"
              aria-pressed={appearance.theme === theme.id}
              onClick={() => update({ theme: theme.id })}
            >
              {theme.label}
            </button>
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span>Color</span>
        <div className="appearance-swatches">
          {accents.map((accent) => (
            <button
              key={accent.id}
              type="button"
              className="swatch"
              data-accent={accent.id}
              aria-label={accent.label}
              aria-pressed={appearance.accent === accent.id}
              onClick={() => update({ accent: accent.id })}
            />
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span>Type</span>
        <div className="appearance-choices">
          {fonts.map((font) => (
            <button
              key={font.id}
              type="button"
              aria-pressed={appearance.font === font.id}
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
