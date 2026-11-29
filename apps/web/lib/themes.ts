/**
 * Themes (DESIGN.md § Themes): a few palettes, each with a light and a dark
 * side, turned into the CSS variables every screen reads. A person can pick
 * one, change its accent and type, put their own picture behind the app, and
 * save the result as a theme of their own, or share it as a file.
 *
 * Plain data and functions: no React, no DOM, so the boot script, the
 * Settings screen and the tests all agree.
 */

export type Mode = "light" | "dark";
export type FontId = "grotesk" | "system" | "plex" | "serif" | "mono";
export type Radius = "tight" | "soft" | "round";

/** The few colours a theme decides; everything else is worked out from them. */
export type Palette = {
  /** The page behind everything. */
  ground: string;
  /** Cards, fields, menus: what content sits on. */
  surface: string;
  /** Text and icons, strongest to faintest. */
  ink: string;
  ink2: string;
  ink3: string;
  /** The one colour that means "act here". */
  accent: string;
  /** Things going wrong: overdue, delete. */
  danger: string;
};

export type ThemePreset = {
  id: string;
  name: string;
  /** One line for the gallery. */
  note: string;
  display: FontId;
  body: FontId;
  radius: Radius;
  light: Palette;
  dark: Palette;
};

export const presets: ThemePreset[] = [
  {
    id: "stone",
    name: "Stone",
    note: "Warm stone, ink and cobalt",
    display: "grotesk",
    body: "system",
    radius: "soft",
    light: { ground: "#f4f3ef", surface: "#fbfaf7", ink: "#111318", ink2: "#454b59", ink3: "#666c79", accent: "#1d4ed8", danger: "#b42318" },
    dark: { ground: "#111318", surface: "#1a1d23", ink: "#f4f3ef", ink2: "#b8bcc5", ink3: "#8f949f", accent: "#7aa0ff", danger: "#ff8a7a" },
  },
  {
    id: "paper",
    name: "Paper",
    note: "Cream paper and amber, a book face for headings",
    display: "serif",
    body: "system",
    radius: "soft",
    light: { ground: "#faf7f0", surface: "#fffdf8", ink: "#1f1a14", ink2: "#4d4539", ink3: "#6e6555", accent: "#a14a08", danger: "#b42318" },
    dark: { ground: "#191510", surface: "#221d17", ink: "#f5efe3", ink2: "#c9bfae", ink3: "#9a907f", accent: "#f0a640", danger: "#ff8a7a" },
  },
  {
    id: "graphite",
    name: "Graphite",
    note: "Black and white, no colour at all",
    display: "system",
    body: "system",
    radius: "tight",
    light: { ground: "#f4f4f5", surface: "#ffffff", ink: "#0b0b0d", ink2: "#47474d", ink3: "#68686f", accent: "#0b0b0d", danger: "#b42318" },
    dark: { ground: "#0b0b0d", surface: "#17171a", ink: "#f4f4f5", ink2: "#b4b4ba", ink3: "#8b8b93", accent: "#f4f4f5", danger: "#ff8a7a" },
  },
  {
    id: "harbour",
    name: "Harbour",
    note: "Cool greys and sea blue",
    display: "grotesk",
    body: "system",
    radius: "round",
    light: { ground: "#eef2f5", surface: "#fafcfd", ink: "#0d1b26", ink2: "#3f5161", ink3: "#5f7181", accent: "#0b6aa2", danger: "#b42318" },
    dark: { ground: "#0b141b", surface: "#132029", ink: "#eaf1f6", ink2: "#a9bccb", ink3: "#7f93a3", accent: "#5cb8f0", danger: "#ff8a7a" },
  },
  {
    id: "clay",
    name: "Clay",
    note: "Sand and terracotta",
    display: "grotesk",
    body: "system",
    radius: "round",
    light: { ground: "#f5efe8", surface: "#fcf9f5", ink: "#21160f", ink2: "#514034", ink3: "#715f51", accent: "#b2421b", danger: "#a8201a" },
    dark: { ground: "#1a1310", surface: "#241b16", ink: "#f6ece4", ink2: "#cbb9ab", ink3: "#9d8b7d", accent: "#f2865c", danger: "#ff8a7a" },
  },
  {
    id: "terminal",
    name: "Terminal",
    note: "Monospace everywhere, for people who live in one",
    display: "mono",
    body: "mono",
    radius: "tight",
    light: { ground: "#f2f1ec", surface: "#fbfaf6", ink: "#171a12", ink2: "#454a3c", ink3: "#656a5b", accent: "#3a6a12", danger: "#b42318" },
    dark: { ground: "#0e100c", surface: "#161a12", ink: "#e5ecd9", ink2: "#aab59a", ink3: "#808b70", accent: "#a3d65c", danger: "#ff8a7a" },
  },
];

export const defaultPreset = presets[0]!;

export const fontStacks: Record<FontId, { label: string; stack: string }> = {
  grotesk: { label: "Grotesk", stack: 'var(--font-grotesk), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  system: { label: "System", stack: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif' },
  plex: { label: "Plex", stack: 'var(--font-plex), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  serif: { label: "Serif", stack: 'var(--font-serif), "Iowan Old Style", Charter, Georgia, serif' },
  mono: { label: "Mono", stack: 'var(--font-plex-mono), ui-monospace, "SF Mono", Menlo, monospace' },
};

const radii: Record<Radius, [number, number, number, number, number]> = {
  tight: [4, 6, 8, 10, 14],
  soft: [6, 8, 12, 16, 20],
  round: [8, 10, 14, 20, 26],
};

// ------------------------------------------------------------------ colour

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}
function hex([r, g, b]: number[]): string {
  return `#${[r, g, b].map((value) => Math.max(0, Math.min(255, Math.round(value!))).toString(16).padStart(2, "0")).join("")}`;
}
/** `a` moved toward `b` by `amount` (0 to 1). */
export function mix(a: string, b: string, amount: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex(x.map((value, i) => value + (y[i]! - value) * amount));
}
export function alpha(color: string, amount: number): string {
  const [r, g, b] = rgb(color);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(amount * 1000) / 1000})`;
}
/** WCAG relative luminance. */
export function luminance(color: string): number {
  const [r, g, b] = rgb(color).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
/** Nudge `color` toward `toward` until it reads at `ratio` against `ground` (text on a page). */
export function readable(color: string, ground: string, ratio = 4.5, toward = luminance(ground) > 0.4 ? "#000000" : "#ffffff"): string {
  let out = color;
  for (let step = 1; step <= 20 && contrast(out, ground) < ratio; step++) out = mix(color, toward, step / 20);
  return out;
}

// ------------------------------------------------------------------ the result

/** What a person chose; everything but `preset` is optional. */
export type ThemeChoice = {
  preset: string;
  /** Their own accent, else the theme's. */
  accent?: string | null;
  display?: FontId | null;
  body?: FontId | null;
  radius?: Radius | null;
  /** A picture is set: surfaces turn to glass so it shows through. */
  wallpaper?: { dim: number; blur: number } | null;
  /** High contrast: solid surfaces, text at 7:1 (WCAG AAA), stronger lines. */
  high?: boolean;
};

export function presetFor(id: string, custom: ThemePreset[] = []): ThemePreset {
  return custom.find((item) => item.id === id) ?? presets.find((item) => item.id === id) ?? defaultPreset;
}

/**
 * Every CSS variable the stylesheet reads, for one theme on one side. Names
 * match apps/web/app/globals.css. Text colours are checked against the
 * ground and moved until they pass WCAG AA.
 */
export function themeVariables(choice: ThemeChoice, mode: Mode, custom: ThemePreset[] = []): Record<string, string> {
  const theme = presetFor(choice.preset, custom);
  const p = theme[mode];
  const dark = mode === "dark";
  const high = Boolean(choice.high);
  // High contrast keeps the theme's hue but pushes the ground to white or black.
  const ground = high ? mix(p.ground, dark ? "#000000" : "#ffffff", 0.85) : p.ground;
  const surface = high ? ground : p.surface;
  const ink = high ? (dark ? "#ffffff" : "#000000") : p.ink;
  const rawAccent = isHex(choice.accent) ? (dark ? mix(choice.accent, "#ffffff", luminance(choice.accent) < 0.15 ? 0.35 : 0) : choice.accent) : p.accent;
  // High contrast: the accent itself is pushed until text on it, and it as text, reads at 7:1.
  const accent = high ? readable(rawAccent, dark ? "#000000" : "#ffffff", 7) : rawAccent;
  // Text is also checked against the darkest tint it sits on (chips, hovers), not only the page.
  const tint = mix(ground, ink, high ? 0.1 : 0);
  const accentText = readable(accent, high ? tint : surface, high ? 7 : 4.5);
  // Text on the accent: whichever of white or the darkest ink reads better.
  const onAccent = contrast("#ffffff", accent) >= contrast("#0b0b0d", accent) ? "#ffffff" : "#0b0b0d";
  const wall = high ? null : (choice.wallpaper ?? null);
  const [xs, sm, md, lg, xl] = radii[choice.radius ?? theme.radius];
  const display = fontStacks[choice.display ?? theme.display].stack;
  const body = fontStacks[choice.body ?? theme.body].stack;
  const shadowInk = dark ? "#000000" : ink;

  return {
    "--bg": ground,
    "--bg-deep": mix(ground, ink, dark ? 0.04 : 0.035),
    // Frame surfaces (sidebar, toolbars): glass when a picture shows through.
    "--surface": wall ? alpha(ground, dark ? 0.55 : 0.6) : alpha(mix(ground, surface, 0.5), 0.82),
    "--surface-strong": wall ? alpha(surface, dark ? 0.86 : 0.9) : surface,
    "--card": wall ? alpha(surface, dark ? 0.9 : 0.94) : surface,
    "--card-hover": wall ? alpha(surface, dark ? 0.96 : 0.98) : mix(surface, ink, 0.015),
    "--glass": high ? surface : alpha(surface, dark ? 0.68 : 0.72),
    "--glass-line": alpha(ink, high ? 0.62 : dark ? 0.14 : 0.12),
    "--ink": ink,
    "--ink-soft": readable(p.ink2, high ? tint : ground, high ? 9 : 7),
    "--ink-faint": readable(p.ink3, high ? tint : ground, high ? 7.2 : 4.5),
    "--line": alpha(ink, high ? 0.34 : dark ? 0.1 : 0.09),
    "--line-strong": alpha(ink, high ? 0.62 : dark ? 0.18 : 0.16),
    "--lane": alpha(ink, dark ? 0.035 : 0.03),
    "--chip": alpha(ink, dark ? 0.08 : 0.055),
    "--hover": alpha(ink, dark ? 0.07 : 0.045),
    "--accent": accent,
    // No second gradient colour any more: kept so old rules still resolve.
    "--accent-2": accent,
    "--accent-deep": mix(accent, dark ? "#ffffff" : "#000000", 0.15),
    "--accent-text": accentText,
    "--accent-soft": alpha(accent, high ? 0.08 : dark ? 0.18 : 0.1),
    "--accent-glow": "transparent",
    "--on-accent": onAccent,
    "--orb-1": "transparent",
    "--orb-2": "transparent",
    "--orb-3": "transparent",
    "--danger": p.danger,
    "--danger-soft": alpha(p.danger, dark ? 0.16 : 0.08),
    "--noise-opacity": "0",
    "--shadow-xs": `0 1px 2px ${alpha(shadowInk, dark ? 0.4 : 0.06)}`,
    "--shadow": `0 1px 2px ${alpha(shadowInk, dark ? 0.35 : 0.05)}, 0 6px 16px -8px ${alpha(shadowInk, dark ? 0.5 : 0.14)}`,
    "--shadow-lift": `0 2px 4px ${alpha(shadowInk, dark ? 0.3 : 0.05)}, 0 14px 30px -12px ${alpha(shadowInk, dark ? 0.6 : 0.25)}`,
    "--shadow-pop": `0 24px 64px -16px ${alpha(shadowInk, dark ? 0.7 : 0.32)}, 0 0 0 1px ${alpha(ink, dark ? 0.12 : 0.08)}`,
    "--inner-hi": dark ? "inset 0 1px 0 rgba(255, 255, 255, 0.04)" : "inset 0 1px 0 rgba(255, 255, 255, 0.6)",
    "--r-xs": `${xs}px`,
    "--r-sm": `${sm}px`,
    "--r-md": `${md}px`,
    "--r-lg": `${lg}px`,
    "--r-xl": `${xl}px`,
    "--font-sans": body,
    "--font-display": display,
    "--wall-dim": wall ? String(Math.max(0, Math.min(0.85, wall.dim))) : "0",
    "--wall-blur": wall ? `${Math.max(0, Math.min(40, wall.blur))}px` : "0px",
  };
}

// ------------------------------------------------------------------ files

/** A theme as a file people can share: `name.hermione-theme.json`. */
export type ThemeFile = { hermioneTheme: 1; name: string; display: FontId; body: FontId; radius: Radius; light: Palette; dark: Palette };

export function themeFile(theme: ThemePreset): string {
  const file: ThemeFile = { hermioneTheme: 1, name: theme.name, display: theme.display, body: theme.body, radius: theme.radius, light: theme.light, dark: theme.dark };
  return `${JSON.stringify(file, null, 2)}\n`;
}

const paletteKeys: (keyof Palette)[] = ["ground", "surface", "ink", "ink2", "ink3", "accent", "danger"];

/** Read a shared theme file; throws a sentence a person can act on. */
export function readThemeFile(text: string, id = `custom-${Date.now().toString(36)}`): ThemePreset {
  let data: Partial<ThemeFile>;
  try {
    data = JSON.parse(text) as Partial<ThemeFile>;
  } catch {
    throw new Error("That file isn't a Hermione theme (it isn't JSON).");
  }
  if (!data || data.hermioneTheme !== 1) throw new Error("That file isn't a Hermione theme.");
  const name = typeof data.name === "string" ? data.name.trim().slice(0, 40) : "";
  if (!name) throw new Error("The theme needs a name.");
  const font = (value: unknown): FontId => (typeof value === "string" && value in fontStacks ? (value as FontId) : "system");
  const palette = (value: unknown, side: string): Palette => {
    const source = (value ?? {}) as Record<string, unknown>;
    const out = {} as Palette;
    for (const key of paletteKeys) {
      if (!isHex(source[key])) throw new Error(`The ${side} side's “${key}” must be a colour like #1d4ed8.`);
      out[key] = (source[key] as string).toLowerCase();
    }
    if (contrast(out.ink, out.ground) < 4.5) throw new Error(`The ${side} side's text is too faint to read on its background.`);
    return out;
  };
  return {
    id,
    name,
    note: "Your theme",
    display: font(data.display),
    body: font(data.body),
    radius: data.radius === "tight" || data.radius === "round" ? data.radius : "soft",
    light: palette(data.light, "light"),
    dark: palette(data.dark, "dark"),
  };
}

/** A new theme from an existing one with a person's own accent. */
export function deriveTheme(base: ThemePreset, name: string, accent: string | null | undefined, id = `custom-${Date.now().toString(36)}`): ThemePreset {
  const own = isHex(accent) ? accent : null;
  return {
    ...base,
    id,
    name: name.trim().slice(0, 40) || `${base.name} (mine)`,
    note: "Your theme",
    light: { ...base.light, accent: own ?? base.light.accent },
    dark: { ...base.dark, accent: own ? mix(own, "#ffffff", luminance(own) < 0.15 ? 0.35 : 0) : base.dark.accent },
  };
}
