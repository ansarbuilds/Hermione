"use client";

import { useEffect, useState } from "react";
import { Icon, type IconName } from "./icons";
import { locales, resolveLocale, setLocale, useT, type Locale } from "@/lib/i18n";

export const accents = [
  { id: "blue", label: "Indigo" },
  { id: "violet", label: "Violet" },
  { id: "teal", label: "Emerald" },
  { id: "orange", label: "Ember" },
  { id: "rose", label: "Rose" },
  { id: "amber", label: "Amber" },
  { id: "slate", label: "Graphite" },
] as const;

export const themes: { id: Theme; label: string; icon: IconName }[] = [
  { id: "system", label: "Auto", icon: "sparkles" },
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
];

export const fonts = [
  { id: "inter", label: "Inter" },
  { id: "plex", label: "Plex" },
  { id: "system", label: "System" },
  { id: "mono", label: "Mono" },
] as const;

export const contrasts = [
  { id: "auto", label: "Auto" },
  { id: "high", label: "High" },
] as const;

export const densities = [
  { id: "comfortable", label: "Comfortable" },
  { id: "compact", label: "Compact" },
] as const;

type Accent = (typeof accents)[number]["id"] | "custom";
type Theme = "system" | "light" | "dark";
type Font = (typeof fonts)[number]["id"];
type Density = (typeof densities)[number]["id"];
type Contrast = (typeof contrasts)[number]["id"];

type TextSize = "small" | "normal" | "large" | "larger";
export type Appearance = { theme: Theme; accent: Accent; font: Font; density: Density; custom: string; text: TextSize; contrast: Contrast; language: "auto" | Locale };

const storageKey = "hermione-appearance-v2";
const fallback: Appearance = { theme: "system", accent: "blue", font: "inter", density: "comfortable", custom: "#4353ff", text: "normal", contrast: "auto", language: "auto" };

function readAppearance(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<Appearance>;
    return {
      theme: saved.theme === "light" || saved.theme === "dark" || saved.theme === "system" ? saved.theme : fallback.theme,
      accent: saved.accent === "custom" || accents.some((item) => item.id === saved.accent) ? (saved.accent as Accent) : fallback.accent,
      font: fonts.some((item) => item.id === saved.font) ? saved.font! : fallback.font,
      density: saved.density === "compact" ? "compact" : "comfortable",
      custom: /^#[0-9a-f]{6}$/i.test(saved.custom ?? "") ? saved.custom! : fallback.custom,
      text: saved.text === "small" || saved.text === "large" || saved.text === "larger" ? saved.text : "normal",
      contrast: saved.contrast === "high" ? "high" : "auto",
      language: saved.language === "en" || saved.language === "fr-CA" ? saved.language : "auto",
    };
  } catch {
    return fallback;
  }
}

/** Lighten or darken a hex colour by mixing with white or black. */
function mix(hex: string, other: string, amount: number) {
  const a = hex.match(/\w\w/g)!.map((part) => parseInt(part, 16));
  const b = other.match(/\w\w/g)!.map((part) => parseInt(part, 16));
  return `#${a.map((value, i) => Math.round(value + (b[i]! - value) * amount).toString(16).padStart(2, "0")).join("")}`;
}

function rgba(hex: string, alpha: number) {
  const [r, g, b] = hex.match(/\w\w/g)!.map((part) => parseInt(part, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function applyAppearance(next: Appearance) {
  const root = document.documentElement;
  const dark = next.theme === "dark" || (next.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  root.dataset.themeChoice = next.theme;
  root.dataset.accent = next.accent;
  root.dataset.font = next.font;
  root.dataset.density = next.density;
  root.dataset.text = next.text;
  // Language (C44): the frame follows it now; more screens as they are translated.
  setLocale(resolveLocale(next.language));
  // High contrast (C42): chosen here, or asked for by macOS (Increase contrast).
  if (next.contrast === "high" || window.matchMedia("(prefers-contrast: more)").matches) root.dataset.contrast = "high";
  else delete root.dataset.contrast;
  if (next.accent === "custom") {
    const c = next.custom;
    root.style.setProperty("--accent", dark ? mix(c, "#ffffff", 0.15) : c);
    root.style.setProperty("--accent-2", mix(c, "#ec4899", 0.45));
    root.style.setProperty("--accent-deep", mix(c, "#000000", 0.18));
    root.style.setProperty("--accent-text", dark ? mix(c, "#ffffff", 0.45) : mix(c, "#000000", 0.12));
    root.style.setProperty("--accent-soft", rgba(c, dark ? 0.16 : 0.1));
    root.style.setProperty("--accent-glow", rgba(c, dark ? 0.5 : 0.35));
    root.style.setProperty("--orb-1", rgba(c, dark ? 0.36 : 0.28));
  } else {
    for (const name of ["--accent", "--accent-2", "--accent-deep", "--accent-text", "--accent-soft", "--accent-glow", "--orb-1"]) root.style.removeProperty(name);
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private mode; the change still applies.
  }
}

/** Change part of the appearance from anywhere (the assistant uses this). */
export function updateAppearance(patch: Partial<Appearance>) {
  const next = { ...readAppearance(), ...patch };
  applyAppearance(next);
  window.dispatchEvent(new Event("hermione:appearance"));
}

export function AppearanceControl() {
  const [appearance, setAppearance] = useState<Appearance>(fallback);
  const t = useT();

  useEffect(() => {
    const saved = readAppearance();
    setAppearance(saved);
    applyAppearance(saved);
    // Follow the system while the choice is Auto.
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const current = readAppearance();
      if (current.theme === "system") applyAppearance(current);
    };
    media.addEventListener("change", onChange);
    const contrastMedia = window.matchMedia("(prefers-contrast: more)");
    const onContrast = () => applyAppearance(readAppearance());
    contrastMedia.addEventListener("change", onContrast);
    const onToggle = () => {
      const current = readAppearance();
      const next = { ...current, theme: (document.documentElement.dataset.theme === "dark" ? "light" : "dark") as Theme };
      setAppearance(next);
      applyAppearance(next);
    };
    window.addEventListener("hermione:toggle-theme", onToggle);
    const onExternal = () => setAppearance(readAppearance());
    window.addEventListener("hermione:appearance", onExternal);
    return () => {
      window.removeEventListener("hermione:appearance", onExternal);
      media.removeEventListener("change", onChange);
      contrastMedia.removeEventListener("change", onContrast);
      window.removeEventListener("hermione:toggle-theme", onToggle);
    };
  }, []);

  function update(patch: Partial<Appearance>) {
    const next = { ...appearance, ...patch };
    setAppearance(next);
    applyAppearance(next);
  }

  return (
    <details className="appearance">
      <summary>
        <span className="appearance-summary">
          <Icon name="palette" size={15} />
          {t("Appearance")}
        </span>
      </summary>
      <div className="appearance-group">
        <span id="appearance-theme">{t("Theme")}</span>
        <div className="appearance-choices" role="group" aria-labelledby="appearance-theme">
          {themes.map((theme) => (
            <button key={theme.id} type="button" aria-pressed={appearance.theme === theme.id} onClick={() => update({ theme: theme.id })} title={theme.id === "system" ? t("Follow macOS") : undefined}>
              <Icon name={theme.icon} size={13} />
              {t(theme.label)}
            </button>
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span id="appearance-color">{t("Colour")}</span>
        <div className="appearance-swatches" role="group" aria-labelledby="appearance-color">
          {accents.map((accent) => (
            <button key={accent.id} type="button" className="swatch" data-accent={accent.id} aria-label={accent.label} title={accent.label} aria-pressed={appearance.accent === accent.id} onClick={() => update({ accent: accent.id })} />
          ))}
          <label className="swatch swatch-custom" data-pressed={appearance.accent === "custom"} title={t("Pick any colour")}>
            <input type="color" value={appearance.custom} aria-label={t("Custom colour")} onChange={(event) => update({ accent: "custom", custom: event.target.value })} />
          </label>
        </div>
      </div>
      <div className="appearance-group">
        <span id="appearance-type">{t("Type")}</span>
        <div className="appearance-choices" role="group" aria-labelledby="appearance-type">
          {fonts.map((font) => (
            <button key={font.id} type="button" aria-pressed={appearance.font === font.id} onClick={() => update({ font: font.id })}>
              {font.label}
            </button>
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span id="appearance-text">{t("Text size")}</span>
        <div className="appearance-choices" role="group" aria-labelledby="appearance-text">
          {(["small", "normal", "large", "larger"] as const).map((size) => (
            <button key={size} type="button" aria-pressed={appearance.text === size} onClick={() => update({ text: size })} aria-label={t({ small: "Small", normal: "Normal", large: "Large", larger: "Larger" }[size])} title={t({ small: "Small", normal: "Normal", large: "Large", larger: "Larger" }[size])}>
              <span style={{ fontSize: { small: 11, normal: 13, large: 15, larger: 17 }[size] }}>A</span>
            </button>
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span id="appearance-contrast">{t("Contrast")}</span>
        <div className="appearance-choices" role="group" aria-labelledby="appearance-contrast">
          {contrasts.map((contrast) => (
            <button key={contrast.id} type="button" aria-pressed={appearance.contrast === contrast.id} onClick={() => update({ contrast: contrast.id })} title={contrast.id === "auto" ? t("Follow macOS (Increase contrast)") : t("Solid surfaces, stronger text and lines")}>
              {t(contrast.label)}
            </button>
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span id="appearance-language">{t("Language")}</span>
        <div className="appearance-choices" role="group" aria-labelledby="appearance-language">
          {locales.map((locale) => (
            <button key={locale.id} type="button" aria-pressed={appearance.language === locale.id} lang={locale.id === "fr-CA" ? "fr-CA" : undefined} onClick={() => update({ language: locale.id })}>
              {locale.id === "auto" ? t("Auto") : locale.id === "fr-CA" ? "Français" : locale.label}
            </button>
          ))}
        </div>
      </div>
      <div className="appearance-group">
        <span id="appearance-density">{t("Density")}</span>
        <div className="appearance-choices" role="group" aria-labelledby="appearance-density">
          {densities.map((density) => (
            <button key={density.id} type="button" aria-pressed={appearance.density === density.id} onClick={() => update({ density: density.id })}>
              {t(density.label)}
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}
