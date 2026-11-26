import "server-only";
import type { WebConfig } from "@/lib/local-store";
import { webTools } from "./prompt";

export { webTools };

/**
 * Web tools for "Hermione AI + Web". The model decides what to look up; the
 * app runs the search and reads pages, and the model answers on this machine.
 * What leaves the Mac: the search words (to SearXNG or Brave) and requests for
 * the pages it opens. Never the workspace.
 */

export const webToolNames = new Set(webTools.map((tool) => tool.function.name));

export const defaultWeb: WebConfig = { enabled: false, engine: "searxng", searxngUrl: "http://127.0.0.1:8888", braveKey: "" };

export type SearchResult = { title: string; url: string; snippet: string };

export async function searchWeb(query: string, config: WebConfig): Promise<SearchResult[]> {
  const q = query.trim().slice(0, 300);
  if (!q) return [];
  if (config.engine === "brave") {
    if (!config.braveKey) throw new Error("Add a Brave Search API key in Settings → Assistant.");
    const response = await fetch(`https://api.search.brave.com/res/v1/web/search?count=6&q=${encodeURIComponent(q)}`, {
      headers: { Accept: "application/json", "X-Subscription-Token": config.braveKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Brave Search answered ${response.status}.`);
    const data = (await response.json()) as { web?: { results?: { title: string; url: string; description?: string }[] } };
    return (data.web?.results ?? []).slice(0, 6).map((item) => ({ title: clean(item.title), url: item.url, snippet: clean(item.description ?? "") }));
  }
  const base = config.searxngUrl.replace(/\/+$/, "");
  const response = await fetch(`${base}/search?format=json&q=${encodeURIComponent(q)}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`SearXNG answered ${response.status}. Is JSON output enabled in its settings.yml?`);
  const data = (await response.json()) as { results?: { title: string; url: string; content?: string }[] };
  return (data.results ?? []).slice(0, 6).map((item) => ({ title: clean(item.title), url: item.url, snippet: clean(item.content ?? "") }));
}

/** Plain text of a page, trimmed to what a small model can read. */
export async function readPage(url: string): Promise<string> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error("That isn't a web address.");
  }
  if (target.protocol !== "https:") throw new Error("Only https:// pages are read.");
  // Never let a page lead the assistant into this machine or the local network.
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|0\.)/i.test(target.hostname) || target.hostname.endsWith(".local")) {
    throw new Error("Local addresses aren't read.");
  }
  const response = await fetch(target, { headers: { Accept: "text/html,text/plain" }, redirect: "follow", signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`The page answered ${response.status}.`);
  const type = response.headers.get("content-type") ?? "";
  if (!/text\/(html|plain)|application\/xhtml/.test(type)) throw new Error("That page isn't text.");
  const html = (await response.text()).slice(0, 2_000_000);
  return htmlToText(html).slice(0, 6000);
}

export function htmlToText(html: string): string {
  return clean(
    html
      .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'"),
  );
}

function clean(text: string) {
  return text
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}
