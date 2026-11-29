"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";
import { toast } from "./toaster";
import { locales, resolveLocale, setLocale, useT, type Locale } from "@/lib/i18n";
import { deriveTheme, fontStacks, isHex, presetFor, presets, readThemeFile, themeFile, themeVariables, type FontId, type Mode, type Radius, type ThemePreset } from "@/lib/themes";

// How Hermione looks on this device (DESIGN.md § Themes). Kept in the
// browser's storage, not the workspace: your colours are yours, not the team's.
// lib/boot-script.ts applies the saved result before the first paint.

/** Accents with names, so the assistant and ⌘K can ask for one in words. */
export const accents = [
  { id: "blue", label: "Cobalt", hex: "#1d4ed8" },
  { id: "teal", label: "Sea", hex: "#0b6aa2" },
  { id: "orange", label: "Ember", hex: "#c2410c" },
  { id: "rose", label: "Rose", hex: "#be123c" },
  { id: "amber", label: "Amber", hex: "#a15c07" },
  { id: "violet", label: "Plum", hex: "#7e22ce" },
  { id: "slate", label: "Graphite", hex: "#334155" },
] as const;

export const themes: { id: ModeChoice; label: string; icon: IconName }[] = [
  { id: "system", label: "Auto", icon: "sparkles" },
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
];

export const fonts = [
  { id: "theme", label: "Theme's" },
  { id: "system", label: "System" },
  { id: "grotesk", label: "Grotesk" },
  { id: "plex", label: "Plex" },
  { id: "serif", label: "Serif" },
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

export const motions = [
  { id: "auto", label: "Auto", note: "Follows Reduce motion in macOS" },
  { id: "full", label: "Full", note: "Every transition" },
  { id: "reduced", label: "Reduced", note: "Fades only, nothing slides" },
] as const;

type ModeChoice = "system" | "light" | "dark";
type AccentChoice = "theme" | (typeof accents)[number]["id"] | "custom";
type FontChoice = (typeof fonts)[number]["id"];
type Density = (typeof densities)[number]["id"];
type Contrast = (typeof contrasts)[number]["id"];
type Motion = (typeof motions)[number]["id"];
type TextSize = "small" | "normal" | "large" | "larger";

export type Appearance = {
  /** Light, dark or follow macOS. (Named `theme` for the assistant's set_theme.) */
  theme: ModeChoice;
  /** Which palette: a built-in one or one of `mine`. */
  preset: string;
  accent: AccentChoice;
  /** The colour when `accent` is "custom". */
  custom: string;
  font: FontChoice;
  radius: "theme" | Radius;
  density: Density;
  text: TextSize;
  contrast: Contrast;
  motion: Motion;
  language: "auto" | Locale;
  /** A picture is set (the picture itself is kept under its own key). */
  wallpaper: { dim: number; blur: number } | null;
  /** Themes this person made or imported. */
  mine: ThemePreset[];
};

const storageKey = "hermione-appearance-v3";
const legacyKey = "hermione-appearance-v2";
const varsKey = "hermione-theme-vars";
const wallpaperKey = "hermione-wallpaper";

const fallback: Appearance = {
  theme: "system",
  preset: "stone",
  accent: "theme",
  custom: "#1d4ed8",
  font: "theme",
  radius: "theme",
  density: "comfortable",
  text: "normal",
  contrast: "auto",
  motion: "auto",
  language: "auto",
  wallpaper: null,
  mine: [],
};

const pick = <T extends string>(value: unknown, allowed: readonly T[], otherwise: T): T => (allowed.includes(value as T) ? (value as T) : otherwise);

function clean(saved: Partial<Appearance> & { accent?: string; font?: string }): Appearance {
  const mine = Array.isArray(saved.mine)
    ? saved.mine.flatMap((theme) => {
        try {
          return [readThemeFile(themeFile(theme), theme.id)];
        } catch {
          return [];
        }
      })
    : [];
  const preset = presetFor(typeof saved.preset === "string" ? saved.preset : "stone", mine).id;
  const wall = saved.wallpaper && typeof saved.wallpaper === "object" ? saved.wallpaper : null;
  return {
    theme: pick(saved.theme, ["system", "light", "dark"], "system"),
    preset,
    // The old default ("blue", indigo) now means "the theme's own colour".
    accent: saved.accent === "blue" && !("preset" in saved) ? "theme" : pick(saved.accent, ["theme", "custom", ...accents.map((a) => a.id)], "theme"),
    custom: isHex(saved.custom) ? saved.custom : fallback.custom,
    font: pick(saved.font, fonts.map((f) => f.id), "theme"),
    radius: pick(saved.radius, ["theme", "tight", "soft", "round"], "theme"),
    density: saved.density === "compact" ? "compact" : "comfortable",
    text: pick(saved.text, ["small", "normal", "large", "larger"], "normal"),
    contrast: saved.contrast === "high" ? "high" : "auto",
    motion: pick(saved.motion, ["auto", "full", "reduced"], "auto"),
    language: saved.language === "en" || saved.language === "fr-CA" ? saved.language : "auto",
    wallpaper: wall ? { dim: Math.max(0, Math.min(0.85, Number(wall.dim) || 0)), blur: Math.max(0, Math.min(40, Number(wall.blur) || 0)) } : null,
    mine,
  };
}

export function readAppearance(): Appearance {
  try {
    const saved = localStorage.getItem(storageKey) ?? localStorage.getItem(legacyKey) ?? "{}";
    return clean(JSON.parse(saved));
  } catch {
    return fallback;
  }
}

function accentHex(next: Appearance): string | null {
  if (next.accent === "custom") return next.custom;
  if (next.accent === "theme") return null;
  return accents.find((item) => item.id === next.accent)?.hex ?? null;
}

function choiceFor(next: Appearance) {
  const font = next.font === "theme" ? null : (next.font as FontId);
  return { preset: next.preset, accent: accentHex(next), body: font, display: font === "mono" ? "mono" : null, radius: next.radius === "theme" ? null : next.radius, wallpaper: next.wallpaper } as const;
}

function readWallpaper(): string | null {
  try {
    return localStorage.getItem(wallpaperKey);
  } catch {
    return null;
  }
}

/** Put the picture behind the app, or take it away. */
function showWallpaper(url: string | null) {
  const root = document.documentElement;
  let style = document.getElementById("hermione-wallpaper");
  if (!url) {
    style?.remove();
    delete root.dataset.wallpaper;
    return;
  }
  if (!style) {
    style = document.createElement("style");
    style.id = "hermione-wallpaper";
    document.head.appendChild(style);
  }
  style.textContent = `:root{--wallpaper:url("${url.replace(/"/g, "")}")}`;
  root.dataset.wallpaper = "on";
}

export function applyAppearance(next: Appearance) {
  const root = document.documentElement;
  const dark = next.theme === "dark" || (next.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const mode: Mode = dark ? "dark" : "light";
  const wallpaper = next.wallpaper ? readWallpaper() : null;
  const high = next.contrast === "high" || window.matchMedia("(prefers-contrast: more)").matches;
  const choice = { ...choiceFor(next), wallpaper: wallpaper ? next.wallpaper : null, high };
  const vars = { light: themeVariables(choice, "light", next.mine), dark: themeVariables(choice, "dark", next.mine) };
  // Turn transitions off for one frame so the whole app changes at once, not colour by colour.
  root.dataset.switching = "true";
  for (const [name, value] of Object.entries(vars[mode])) root.style.setProperty(name, value);
  requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.switching));
  root.dataset.theme = mode;
  root.dataset.themeChoice = next.theme;
  root.dataset.preset = next.preset;
  root.dataset.density = next.density;
  root.dataset.text = next.text;
  root.dataset.motion = next.motion;
  root.style.colorScheme = mode;
  setLocale(resolveLocale(next.language));
  if (high) root.dataset.contrast = "high";
  else delete root.dataset.contrast;
  showWallpaper(wallpaper);
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    localStorage.setItem(varsKey, JSON.stringify(vars));
  } catch {
    // Storage can be unavailable in private mode; the change still applies.
  }
}

/** Change part of the appearance from anywhere (the assistant and ⌘K use this). */
export function updateAppearance(patch: Partial<Appearance>) {
  const next = clean({ ...readAppearance(), ...patch });
  applyAppearance(next);
  window.dispatchEvent(new Event("hermione:appearance"));
}

/** Keep the app in step with macOS (dark mode, contrast) and with changes made elsewhere. */
export function useAppearance(): [Appearance, (patch: Partial<Appearance>) => void] {
  const [appearance, setAppearance] = useState<Appearance>(fallback);
  useEffect(() => {
    const saved = readAppearance();
    setAppearance(saved);
    applyAppearance(saved);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => {
      const current = readAppearance();
      if (current.theme === "system") applyAppearance(current);
    };
    const contrastMedia = window.matchMedia("(prefers-contrast: more)");
    const onContrast = () => applyAppearance(readAppearance());
    const onToggle = () => {
      const current = readAppearance();
      const next = { ...current, theme: (document.documentElement.dataset.theme === "dark" ? "light" : "dark") as ModeChoice };
      setAppearance(next);
      applyAppearance(next);
    };
    const onExternal = () => setAppearance(readAppearance());
    media.addEventListener("change", onScheme);
    contrastMedia.addEventListener("change", onContrast);
    window.addEventListener("hermione:toggle-theme", onToggle);
    window.addEventListener("hermione:appearance", onExternal);
    return () => {
      media.removeEventListener("change", onScheme);
      contrastMedia.removeEventListener("change", onContrast);
      window.removeEventListener("hermione:toggle-theme", onToggle);
      window.removeEventListener("hermione:appearance", onExternal);
    };
  }, []);
  const update = (patch: Partial<Appearance>) => {
    const next = clean({ ...readAppearance(), ...patch });
    setAppearance(next);
    applyAppearance(next);
    window.dispatchEvent(new Event("hermione:appearance"));
  };
  return [appearance, update];
}

/** The sidebar's corner: light/dark at a click, the rest in Settings. */
export function AppearanceControl() {
  const [appearance, update] = useAppearance();
  const pathname = usePathname();
  const t = useT();
  const slug = pathname.match(/^\/w\/([^/]+)/)?.[1];
  const dark = typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
  return (
    <div className="appearance-quick">
      <button type="button" className="icon-button" aria-label={dark ? t("Light") : t("Dark")} title={dark ? t("Light") : t("Dark")} onClick={() => update({ theme: dark ? "light" : "dark" })}>
        <Icon name={dark ? "sun" : "moon"} size={15} />
      </button>
      {slug ? (
        <a className="icon-button" href={`/w/${slug}/settings?section=appearance`} aria-label={t("Appearance")} title={`${t("Appearance")}: ${presetFor(appearance.preset, appearance.mine).name}`}>
          <Icon name="palette" size={15} />
        </a>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ Settings › Appearance

/** Shrink a picture so it fits in the browser's storage and paints fast. */
async function shrink(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Pick a picture (JPEG, PNG, HEIC or WebP).");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Hermione couldn't open that picture.");
  });
  for (const edge of [2400, 1800, 1280]) {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.82);
    if (url.length < 1_800_000) return url;
  }
  throw new Error("That picture is too detailed to keep. Try a smaller one.");
}

export function ThemeCard({ theme, mode, selected, onPick, onRemove }: { theme: ThemePreset; mode: Mode; selected: boolean; onPick: () => void; onRemove?: () => void }) {
  const p = theme[mode];
  return (
    <div className="theme-card" data-selected={selected || undefined}>
      <button type="button" className="theme-pick" aria-pressed={selected} onClick={onPick}>
        <span className="theme-preview" style={{ background: p.ground, color: p.ink }} aria-hidden="true">
          <span className="theme-preview-side" style={{ background: p.surface, borderColor: `${p.ink}14` }}>
            <i style={{ background: p.ink, opacity: 0.8 }} />
            <i style={{ background: p.ink3 }} />
            <i style={{ background: p.ink3 }} />
          </span>
          <span className="theme-preview-main">
            <b style={{ fontFamily: fontStacks[theme.display].stack }}>Aa</b>
            <span className="theme-preview-card" style={{ background: p.surface, borderColor: `${p.ink}1a` }}>
              <i style={{ background: p.ink2 }} />
              <i style={{ background: p.accent, width: "38%" }} />
            </span>
          </span>
        </span>
        <span className="theme-name">{theme.name}</span>
        <span className="theme-note">{theme.note}</span>
      </button>
      {onRemove ? (
        <button type="button" className="theme-remove icon-button" aria-label={`Remove ${theme.name}`} onClick={onRemove}>
          <Icon name="trash" size={13} />
        </button>
      ) : null}
    </div>
  );
}

export function Choices<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={value === option.id} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function AppearanceSettings() {
  const [appearance, update] = useAppearance();
  const [wallpaper, setWallpaper] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("light");
  const file = useRef<HTMLInputElement>(null);
  const themeInput = useRef<HTMLInputElement>(null);
  const t = useT();

  useEffect(() => {
    setWallpaper(readWallpaper());
    const sync = () => setMode(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    sync();
    window.addEventListener("hermione:appearance", sync);
    return () => window.removeEventListener("hermione:appearance", sync);
  }, [appearance.theme]);

  async function choosePicture(picked: File | undefined) {
    if (!picked) return;
    try {
      const url = await shrink(picked);
      localStorage.setItem(wallpaperKey, url);
      setWallpaper(url);
      update({ wallpaper: appearance.wallpaper ?? { dim: 0.25, blur: 0 } });
      toast({ message: "Picture set. Move the sliders to taste.", tone: "success" });
    } catch (error) {
      toast({ message: error instanceof Error && error.name !== "QuotaExceededError" ? error.message : "There isn't room to keep that picture. Try a smaller one.", tone: "error" });
    }
  }

  function removePicture() {
    try {
      localStorage.removeItem(wallpaperKey);
    } catch {}
    setWallpaper(null);
    update({ wallpaper: null });
  }

  function saveMine() {
    const base = presetFor(appearance.preset, appearance.mine);
    const name = window.prompt("Name your theme", `${base.name} (mine)`);
    if (!name) return;
    const made = deriveTheme(base, name, accentHex(appearance));
    if (appearance.font !== "theme") {
      made.body = appearance.font as FontId;
      if (appearance.font === "mono") made.display = "mono";
    }
    if (appearance.radius !== "theme") made.radius = appearance.radius;
    update({ mine: [...appearance.mine, made], preset: made.id, accent: "theme", font: "theme", radius: "theme" });
    toast({ message: `Saved “${made.name}”.`, tone: "success" });
  }

  function exportTheme() {
    const theme = presetFor(appearance.preset, appearance.mine);
    const blob = new Blob([themeFile(accentHex(appearance) ? deriveTheme(theme, theme.name, accentHex(appearance)) : theme)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${theme.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.hermione-theme.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function importTheme(picked: File | undefined) {
    if (!picked) return;
    try {
      const theme = readThemeFile(await picked.text());
      update({ mine: [...appearance.mine, theme], preset: theme.id, accent: "theme" });
      toast({ message: `Added “${theme.name}”.`, tone: "success" });
    } catch (error) {
      toast({ message: error instanceof Error ? error.message : "That theme couldn't be read.", tone: "error" });
    }
  }

  const all = [...presets, ...appearance.mine];

  return (
    <div className="appearance-settings">
      <section className="group-block">
        <h3 className="group-title">{t("Theme")}</h3>
        <div className="theme-grid">
          {all.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              mode={mode}
              selected={appearance.preset === theme.id}
              onPick={() => update({ preset: theme.id })}
              onRemove={appearance.mine.some((item) => item.id === theme.id) ? () => update({ mine: appearance.mine.filter((item) => item.id !== theme.id), preset: appearance.preset === theme.id ? "stone" : appearance.preset }) : undefined}
            />
          ))}
        </div>
        <div className="group-actions">
          <button type="button" className="button button-sm button-ghost" onClick={saveMine}>
            <Icon name="plus" size={13} /> {t("Save as my theme")}
          </button>
          <button type="button" className="button button-sm button-ghost" onClick={exportTheme}>
            <Icon name="download" size={13} /> {t("Share as a file")}
          </button>
          <button type="button" className="button button-sm button-ghost" onClick={() => themeInput.current?.click()}>
            <Icon name="file" size={13} /> {t("Add a theme file")}
          </button>
          <input ref={themeInput} type="file" accept=".json,application/json" hidden onChange={(event) => void importTheme(event.target.files?.[0]).finally(() => (event.target.value = ""))} />
        </div>
      </section>

      <section className="group-block">
        <div className="group">
          <div className="row">
            <span>{t("Mode")}</span>
            <Choices label={t("Mode")} value={appearance.theme} options={themes.map((item) => ({ id: item.id, label: t(item.label) }))} onChange={(theme) => update({ theme })} />
          </div>
          <div className="row">
            <span>{t("Colour")}</span>
            <div className="swatches" role="radiogroup" aria-label={t("Colour")}>
              <button type="button" role="radio" className="swatch swatch-theme" aria-checked={appearance.accent === "theme"} title={t("The theme's own")} aria-label={t("The theme's own")} style={{ background: presetFor(appearance.preset, appearance.mine)[mode].accent }} onClick={() => update({ accent: "theme" })} />
              {accents.map((accent) => (
                <button key={accent.id} type="button" role="radio" className="swatch" aria-checked={appearance.accent === accent.id} title={accent.label} aria-label={accent.label} style={{ background: accent.hex }} onClick={() => update({ accent: accent.id })} />
              ))}
              <label className="swatch swatch-custom" data-checked={appearance.accent === "custom" || undefined} title={t("Pick any colour")} style={appearance.accent === "custom" ? { background: appearance.custom } : undefined}>
                <input type="color" value={appearance.custom} aria-label={t("Custom colour")} onChange={(event) => update({ accent: "custom", custom: event.target.value })} />
              </label>
            </div>
          </div>
          <div className="row">
            <span>{t("Type")}</span>
            <Choices label={t("Type")} value={appearance.font} options={fonts.map((item) => ({ id: item.id, label: t(item.label) }))} onChange={(font) => update({ font })} />
          </div>
          <div className="row">
            <span>{t("Corners")}</span>
            <Choices
              label={t("Corners")}
              value={appearance.radius}
              options={[
                { id: "theme", label: t("Theme's") },
                { id: "tight", label: t("Tight") },
                { id: "soft", label: t("Soft") },
                { id: "round", label: t("Round") },
              ]}
              onChange={(radius) => update({ radius })}
            />
          </div>
        </div>
      </section>

      <section className="group-block">
        <h3 className="group-title">{t("Picture")}</h3>
        <div className="group">
          <div className="row wallpaper-row">
            <span className="wallpaper-thumb" style={wallpaper ? { backgroundImage: `url("${wallpaper}")` } : undefined} aria-hidden="true">
              {wallpaper ? null : <Icon name="palette" size={16} />}
            </span>
            <span className="row-text">
              <strong>{wallpaper ? t("Your picture") : t("No picture")}</strong>
              <span className="muted">{t("Shows behind the sidebar and menus, which turn to glass. It stays on this Mac.")}</span>
            </span>
            <span className="row-end">
              {wallpaper ? (
                <button type="button" className="button button-sm button-ghost" onClick={removePicture}>
                  {t("Remove")}
                </button>
              ) : null}
              <button type="button" className="button button-sm" onClick={() => file.current?.click()}>
                {wallpaper ? t("Change…") : t("Choose…")}
              </button>
            </span>
            <input ref={file} type="file" accept="image/*" hidden onChange={(event) => void choosePicture(event.target.files?.[0]).finally(() => (event.target.value = ""))} />
          </div>
          {wallpaper && appearance.wallpaper ? (
            <>
              <label className="row">
                <span>{t("Dim")}</span>
                <input className="slider" type="range" min={0} max={0.8} step={0.05} value={appearance.wallpaper.dim} onChange={(event) => update({ wallpaper: { ...appearance.wallpaper!, dim: Number(event.target.value) } })} />
              </label>
              <label className="row">
                <span>{t("Blur")}</span>
                <input className="slider" type="range" min={0} max={40} step={2} value={appearance.wallpaper.blur} onChange={(event) => update({ wallpaper: { ...appearance.wallpaper!, blur: Number(event.target.value) } })} />
              </label>
            </>
          ) : null}
        </div>
      </section>

      <section className="group-block">
        <h3 className="group-title">{t("Reading and motion")}</h3>
        <div className="group">
          <div className="row">
            <span>{t("Text size")}</span>
            <Choices
              label={t("Text size")}
              value={appearance.text}
              options={(["small", "normal", "large", "larger"] as const).map((size) => ({ id: size, label: t({ small: "Small", normal: "Normal", large: "Large", larger: "Larger" }[size]) }))}
              onChange={(text) => update({ text })}
            />
          </div>
          <div className="row">
            <span>{t("Density")}</span>
            <Choices label={t("Density")} value={appearance.density} options={densities.map((item) => ({ id: item.id, label: t(item.label) }))} onChange={(density) => update({ density })} />
          </div>
          <div className="row">
            <span>{t("Motion")}</span>
            <Choices label={t("Motion")} value={appearance.motion} options={motions.map((item) => ({ id: item.id, label: t(item.label) }))} onChange={(motion) => update({ motion })} />
          </div>
          <div className="row">
            <span>{t("Contrast")}</span>
            <Choices label={t("Contrast")} value={appearance.contrast} options={contrasts.map((item) => ({ id: item.id, label: t(item.label) }))} onChange={(contrast) => update({ contrast })} />
          </div>
          <div className="row">
            <span>{t("Language")}</span>
            <Choices label={t("Language")} value={appearance.language} options={locales.map((locale) => ({ id: locale.id, label: locale.id === "auto" ? t("Auto") : locale.id === "fr-CA" ? "Français" : locale.label }))} onChange={(language) => update({ language })} />
          </div>
        </div>
        <p className="group-foot">{motions.find((item) => item.id === appearance.motion)?.note}. {t("High contrast makes every surface solid and every line stronger.")}</p>
      </section>
    </div>
  );
}
