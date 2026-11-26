import type { WebConfig } from "../library";

/**
 * The assistant's only ways out of the app: a model server, a web search and
 * reading one public page. apps/web uses fetch (fetchNet); the desktop app
 * sends them through Rust (apps/app). Each throws an Error with a sentence a
 * person can act on.
 */
export type AssistantNet = {
  /** GET /v1/models, or POST /v1/chat/completions with a JSON body, on an OpenAI-compatible server. Returns the response body. */
  model(baseUrl: string, path: "/v1/models" | "/v1/chat/completions", body: string | null, timeoutMs: number): Promise<string>;
  /** Run a search with the configured engine. Returns the engine's JSON. */
  search(config: WebConfig, query: string): Promise<string>;
  /** An https page on the public internet. */
  page(url: string): Promise<{ contentType: string; text: string }>;
};

/** Never let a page lead the assistant into this machine or the local network. */
export function isLocalHost(hostname: string): boolean {
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|0\.|\[?f[cd]|\[?fe80)/i.test(hostname) || hostname.endsWith(".local");
}

export function checkPageUrl(url: string): URL {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error("That isn't a web address.");
  }
  if (target.protocol !== "https:") throw new Error("Only https:// pages are read.");
  if (isLocalHost(target.hostname)) throw new Error("Local addresses aren't read.");
  return target;
}

/** The address a search goes to, and the header it needs. */
export function searchRequest(config: WebConfig, query: string): { url: string; headers: Record<string, string> } {
  const q = encodeURIComponent(query);
  if (config.engine === "brave") {
    if (!config.braveKey) throw new Error("Add a Brave Search API key in Settings → Assistant.");
    return { url: `https://api.search.brave.com/res/v1/web/search?count=6&q=${q}`, headers: { Accept: "application/json", "X-Subscription-Token": config.braveKey } };
  }
  return { url: `${config.searxngUrl.replace(/\/+$/, "")}/search?format=json&q=${q}`, headers: { Accept: "application/json" } };
}

const modelBase = (baseUrl: string) => baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");

/** The network through fetch: Node (apps/web) and browsers. */
export const fetchNet: AssistantNet = {
  async model(baseUrl, path, body, timeoutMs) {
    const response = await fetch(`${modelBase(baseUrl)}${path}`, {
      method: body === null ? "GET" : "POST",
      headers: body === null ? undefined : { "Content-Type": "application/json" },
      body: body ?? undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(path === "/v1/models" ? `The server answered ${response.status}.` : `The model server answered ${response.status}.`);
    return response.text();
  },
  async search(config, query) {
    const { url, headers } = searchRequest(config, query);
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      throw new Error(config.engine === "brave" ? `Brave Search answered ${response.status}.` : `SearXNG answered ${response.status}. Is JSON output enabled in its settings.yml?`);
    }
    return response.text();
  },
  async page(url) {
    const target = checkPageUrl(url);
    const response = await fetch(target, { headers: { Accept: "text/html,text/plain" }, redirect: "follow", signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error(`The page answered ${response.status}.`);
    // A redirect may not lead somewhere local either.
    if (response.url && isLocalHost(new URL(response.url).hostname)) throw new Error("Local addresses aren't read.");
    return { contentType: response.headers.get("content-type") ?? "", text: (await response.text()).slice(0, 2_000_000) };
  },
};
