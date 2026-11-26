import type { WebConfig } from "../library";
import { checkPageUrl, type AssistantNet } from "./net";
import { webTools } from "./prompt";

export { webTools };

/**
 * Web tools for "Hermione AI + Web". The model decides what to look up; the
 * app runs the search and reads pages, and the model answers on this machine.
 * Requests go through an AssistantNet (net.ts). What leaves the Mac: the search words (to SearXNG or Brave) and requests for
 * the pages it opens. Never the workspace.
 */

export const webToolNames = new Set(webTools.map((tool) => tool.function.name));

export const defaultWeb: WebConfig = { enabled: false, engine: "searxng", searxngUrl: "http://127.0.0.1:8888", braveKey: "" };

export type SearchResult = { title: string; url: string; snippet: string };

export async function searchWeb(net: AssistantNet, query: string, config: WebConfig): Promise<SearchResult[]> {
  const q = query.trim().slice(0, 300);
  if (!q) return [];
  const raw = await net.search(config, q);
  if (config.engine === "brave") {
    const data = JSON.parse(raw) as { web?: { results?: { title: string; url: string; description?: string }[] } };
    return (data.web?.results ?? []).slice(0, 6).map((item) => ({ title: clean(item.title), url: item.url, snippet: clean(item.description ?? "") }));
  }
  const data = JSON.parse(raw) as { results?: { title: string; url: string; content?: string }[] };
  return (data.results ?? []).slice(0, 6).map((item) => ({ title: clean(item.title), url: item.url, snippet: clean(item.content ?? "") }));
}

/** Plain text of a page, trimmed to what a small model can read. */
export async function readPage(net: AssistantNet, url: string): Promise<string> {
  checkPageUrl(url);
  const { contentType, text } = await net.page(url);
  if (!/text\/(html|plain)|application\/xhtml/.test(contentType)) throw new Error("That page isn't text.");
  return htmlToText(text.slice(0, 2_000_000)).slice(0, 6000);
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
