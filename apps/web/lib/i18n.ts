"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Translation groundwork (C44). Strings are written in English in the code
 * and looked up here by that English text, gettext style, so an untranslated
 * string simply stays English. `{name}` placeholders are filled from `vars`.
 *
 * The server always renders English; after hydration the page switches to the
 * chosen language (useSyncExternalStore's server snapshot), so the two never
 * disagree during hydration.
 */

export type Locale = "en" | "fr-CA";
export const locales: { id: "auto" | Locale; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "en", label: "English" },
  { id: "fr-CA", label: "Français (Canada)" },
];

const frCA: Record<string, string> = {
  // The frame
  Workspace: "Espace de travail",
  Home: "Accueil",
  "My day": "Ma journée",
  Inbox: "Boîte de réception",
  Triage: "Tri",
  Planning: "Planification",
  Epics: "Épopées",
  Board: "Tableau",
  Backlog: "Carnet",
  Issues: "Tickets",
  Sprints: "Sprints",
  Roadmap: "Feuille de route",
  Calendar: "Calendrier",
  Workload: "Charge de travail",
  Goals: "Objectifs",
  Reports: "Rapports",
  Releases: "Versions",
  Knowledge: "Connaissances",
  Pages: "Pages",
  Settings: "Paramètres",
  "{count} items": "{count} éléments",
  "{count} unread": "{count} non lus",
  // Appearance
  Appearance: "Apparence",
  Theme: "Thème",
  Auto: "Auto",
  Light: "Clair",
  Dark: "Sombre",
  Colour: "Couleur",
  Type: "Police",
  "Text size": "Taille du texte",
  Contrast: "Contraste",
  High: "Élevé",
  Density: "Densité",
  Small: "Petit",
  Normal: "Normal",
  Large: "Grand",
  Larger: "Très grand",
  Comfortable: "Confortable",
  Compact: "Compact",
  Language: "Langue",
  "Follow macOS": "Suivre macOS",
  "Follow macOS (Increase contrast)": "Suivre macOS (Augmenter le contraste)",
  "Solid surfaces, stronger text and lines": "Surfaces opaques, texte et traits plus marqués",
  "Pick any colour": "Choisir une couleur",
  "Custom colour": "Couleur personnalisée",
  Mode: "Mode",
  Corners: "Coins",
  "Theme's": "Du thème",
  Tight: "Serrés",
  Soft: "Doux",
  Round: "Ronds",
  Motion: "Mouvement",
  Picture: "Image",
  "Reading and motion": "Lecture et mouvement",
  "The theme's own": "Celle du thème",
  "Save as my theme": "Enregistrer comme mon thème",
  "Share as a file": "Partager en fichier",
  "Add a theme file": "Ajouter un fichier de thème",
  "Your picture": "Votre image",
  "No picture": "Aucune image",
  "Shows behind the sidebar and menus, which turn to glass. It stays on this Mac.": "S'affiche derrière la barre latérale et les menus, qui deviennent translucides. Elle reste sur ce Mac.",
  "Change…": "Changer…",
  "Choose…": "Choisir…",
  Remove: "Retirer",
  Dim: "Assombrir",
  Blur: "Flou",
  "High contrast makes every surface solid and every line stronger.": "Le contraste élevé rend chaque surface opaque et chaque trait plus marqué.",
  // Right-click menu
  "Actions for {name}": "Actions pour {name}",
  "Move {name} to": "Déplacer {name} vers",
  "Priority for {name}": "Priorité de {name}",
  Open: "Ouvrir",
  Status: "Statut",
  Priority: "Priorité",
  "Assign to me": "M’assigner",
  "Copy key": "Copier la clé",
  "Copy link": "Copier le lien",
  Archive: "Archiver",
  Restore: "Restaurer",
  "Move to Trash": "Mettre à la corbeille",
  Back: "Retour",
  Highest: "La plus haute",
  Medium: "Moyenne",
  Low: "Basse",
  Lowest: "La plus basse",
  "{what} copied.": "{what} copié.",
  "Couldn't copy. Try again.": "Copie impossible. Réessayez.",
  Key: "Clé",
  Link: "Lien",
  // Shortcuts
  "Keyboard shortcuts": "Raccourcis clavier",
  "Change these shortcuts": "Modifier ces raccourcis",
  Anywhere: "Partout",
  "Go to": "Aller à",
  Writing: "Rédaction",
  Close: "Fermer",
};

const catalogs: Record<Locale, Record<string, string>> = { en: {}, "fr-CA": frCA };

/** The language a setting means here: "auto" follows the system's. */
export function resolveLocale(choice: string | undefined): Locale {
  if (choice === "en" || choice === "fr-CA") return choice;
  const system = typeof navigator !== "undefined" ? navigator.language : "en";
  return system.toLowerCase().startsWith("fr") ? "fr-CA" : "en";
}

export function translate(locale: Locale, text: string, vars?: Record<string, string | number>): string {
  const template = catalogs[locale][text] ?? text;
  return vars ? template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : template;
}

let current: Locale = typeof document !== "undefined" && document.documentElement.lang === "fr-CA" ? "fr-CA" : "en";
const listeners = new Set<() => void>();

export function setLocale(locale: Locale) {
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  if (locale === current) return;
  current = locale;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, () => current, () => "en");
}

/** `t("Board")`, `t("{count} items", { count: 3 })`. */
export function useT() {
  const locale = useLocale();
  return useCallback((text: string, vars?: Record<string, string | number>) => translate(locale, text, vars), [locale]);
}
