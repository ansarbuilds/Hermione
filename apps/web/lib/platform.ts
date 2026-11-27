"use client";

import { useSyncExternalStore } from "react";

/** A Mac, iPad or iPhone: shortcuts there use ⌘. Elsewhere (Windows, Linux) they use Ctrl (G2). */
export function isApple(): boolean {
  if (typeof navigator === "undefined") return true;
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || "";
  return platform ? /mac|iphone|ipad|ipod/i.test(platform) : /Mac|iPhone|iPad/.test(navigator.userAgent);
}

const never = () => () => {};

/** True on Apple systems; the server renders the Mac labels and the page switches after it loads. */
export function useApple(): boolean {
  return useSyncExternalStore(never, isApple, () => true);
}

const names: Record<string, string> = { "⌘": "Ctrl", "⇧": "Shift", "⌥": "Alt", "↵": "Enter", "⌃": "Ctrl" };

/** Key caps for this system: ["⌘", "⇧", "Z"] → ["Ctrl", "Shift", "Z"] off a Mac. */
export function keyCaps(parts: string[], apple: boolean): string[] {
  if (apple) return parts;
  const mapped = parts.map((part) => names[part] ?? part);
  // Ctrl first, as Windows writes it.
  return [...mapped.filter((part) => part === "Ctrl"), ...mapped.filter((part) => part !== "Ctrl")];
}

/** A shortcut inside text: "Bold (⌘B)" → "Bold (Ctrl+B)", "⇧⌘Z" → "Ctrl+Shift+Z" off a Mac. */
export function keyText(text: string, apple: boolean): string {
  if (apple) return text;
  return text.replace(/[⌘⇧⌥⌃]+[^\s)]?/g, (combo) => keyCaps([...combo], false).join("+"));
}
