//! The assistant's ways out of the app (B10 in docs/plan.md): a model server,
//! a web search, and reading one public web page. The single-page app calls
//! these instead of `fetch`, so the webview needs no network access of its
//! own and every request is checked here.
//!
//! What leaves the Mac: requests to the model server the person chose
//! (normally on this machine), the search words (to their SearXNG or to
//! Brave), and requests for pages the assistant opens. Never the workspace.

use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::Once;
use std::time::Duration;

use reqwest::{redirect, Client, Url};
use serde::{Deserialize, Serialize};
use specta::Type;

const USER_AGENT: &str = concat!("Hermione/", env!("CARGO_PKG_VERSION"));
/// Pages are cut here; a small model reads a few thousand characters of them.
const PAGE_LIMIT: usize = 2_000_000;
const REPLY_LIMIT: usize = 8_000_000;

fn client(timeout: Duration) -> Result<Client, String> {
    builder().timeout(timeout).redirect(redirect::Policy::none()).build().map_err(|error| format!("Hermione couldn't set up a connection: {error}"))
}

fn builder() -> reqwest::ClientBuilder {
    static TLS: Once = Once::new();
    TLS.call_once(|| {
        // The updater may have installed one already; either is fine.
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
    Client::builder().user_agent(USER_AGENT)
}

/// For addresses Hermione trusts (its model list and the downloads that list
/// signs): follows redirects, as GitHub releases and Hugging Face use them.
/// `timeout` None is for multi-gigabyte downloads.
pub(crate) fn trusted_client(timeout: Option<Duration>) -> Result<Client, String> {
    let mut builder = builder().redirect(redirect::Policy::limited(10)).connect_timeout(Duration::from_secs(15));
    if let Some(timeout) = timeout {
        builder = builder.timeout(timeout);
    }
    builder.build().map_err(|error| format!("Hermione couldn't set up a connection: {error}"))
}

fn friendly(error: reqwest::Error, what: &str) -> String {
    if error.is_timeout() {
        format!("{what} took too long to answer.")
    } else if error.is_connect() {
        format!("Couldn't reach {what}. Check it's running and the address is right.")
    } else {
        format!("{what} couldn't be reached: {error}")
    }
}

/// Read a body, refusing more than `limit` bytes.
async fn body_text(mut response: reqwest::Response, limit: usize) -> Result<String, String> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| format!("The answer stopped part way: {error}"))? {
        let room = limit.saturating_sub(bytes.len());
        bytes.extend_from_slice(&chunk[..chunk.len().min(room)]);
        if bytes.len() >= limit {
            break;
        }
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn http_url(raw: &str, what: &str) -> Result<Url, String> {
    let url = Url::parse(raw.trim()).map_err(|_| format!("{what} needs a full address like http://127.0.0.1:8080."))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(format!("{what} needs an http:// or https:// address."));
    }
    Ok(url)
}

// ------------------------------------------------------------------ model

/// GET /v1/models, or POST /v1/chat/completions with a JSON body, on an
/// OpenAI-compatible server (llama.cpp, Ollama, LM Studio, vLLM). Returns the body.
#[tauri::command]
#[specta::specta]
pub async fn net_model(base_url: String, path: String, body: Option<String>, timeout_ms: u32) -> Result<String, String> {
    if path != "/v1/models" && path != "/v1/chat/completions" {
        return Err("The assistant only talks to a model's /v1/models and /v1/chat/completions.".into());
    }
    let base = http_url(base_url.trim_end_matches('/').trim_end_matches("/v1"), "The model server")?;
    let url = Url::parse(&format!("{}{}", base.as_str().trim_end_matches('/'), path)).map_err(|error| error.to_string())?;
    let client = client(Duration::from_millis(u64::from(timeout_ms.clamp(1_000, 300_000))))?;
    let request = match body {
        Some(body) => client.post(url).header("Content-Type", "application/json").body(body),
        None => client.get(url),
    };
    let response = request.send().await.map_err(|error| friendly(error, "The model server"))?;
    if !response.status().is_success() {
        let who = if path == "/v1/models" { "The server" } else { "The model server" };
        return Err(format!("{who} answered {}.", response.status().as_u16()));
    }
    body_text(response, REPLY_LIMIT).await
}

// ------------------------------------------------------------------ search

/// The web settings from Settings → Assistant (the same shape as `WebConfig`).
#[derive(Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchConfig {
    pub engine: String,
    pub searxng_url: String,
    pub brave_key: String,
}

/// Search with Brave or the person's SearXNG. Returns the engine's JSON.
#[tauri::command]
#[specta::specta]
pub async fn net_search(config: SearchConfig, query: String) -> Result<String, String> {
    let query: String = query.trim().chars().take(300).collect();
    let client = client(Duration::from_secs(10))?;
    let request = if config.engine == "brave" {
        if config.brave_key.trim().is_empty() {
            return Err("Add a Brave Search API key in Settings → Assistant.".into());
        }
        let mut url = Url::parse("https://api.search.brave.com/res/v1/web/search").expect("valid URL");
        url.query_pairs_mut().append_pair("count", "6").append_pair("q", &query);
        client.get(url).header("Accept", "application/json").header("X-Subscription-Token", config.brave_key.trim())
    } else {
        let base = http_url(config.searxng_url.trim_end_matches('/'), "SearXNG")?;
        let mut url = Url::parse(&format!("{}/search", base.as_str().trim_end_matches('/'))).map_err(|error| error.to_string())?;
        url.query_pairs_mut().append_pair("format", "json").append_pair("q", &query);
        client.get(url).header("Accept", "application/json")
    };
    let engine = if config.engine == "brave" { "Brave Search" } else { "SearXNG" };
    let response = request.send().await.map_err(|error| friendly(error, engine))?;
    if !response.status().is_success() {
        let status = response.status().as_u16();
        return Err(if config.engine == "brave" {
            format!("Brave Search answered {status}.")
        } else {
            format!("SearXNG answered {status}. Is JSON output enabled in its settings.yml?")
        });
    }
    body_text(response, REPLY_LIMIT).await
}

// ------------------------------------------------------------------ pages

/// True for addresses on the public internet: not this machine, the local
/// network, link-local, carrier-grade NAT or anything reserved.
pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            !(v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_documentation()
                || v4.is_multicast()
                || a == 0
                || (a == 100 && (64..128).contains(&b))
                || a >= 240)
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_public(IpAddr::V4(v4));
            }
            let first = v6.segments()[0];
            !(v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80)
        }
    }
}

/// An https address whose host is on the public internet, checked after
/// looking the name up, so a name can't point the assistant at this machine.
/// Returns the host and the addresses that passed: the request must connect to
/// those, not look the name up again (a second answer could be local: DNS rebinding).
async fn public_https(url: &Url) -> Result<(String, Vec<SocketAddr>), String> {
    if url.scheme() != "https" {
        return Err("Only https:// pages are read.".into());
    }
    let host = url.host_str().ok_or("That isn't a web address.")?.trim_matches(['[', ']']).to_string();
    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return Err("Local addresses aren't read.".into());
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let lookup = host.clone();
    let addresses = tauri::async_runtime::spawn_blocking(move || (lookup.as_str(), port).to_socket_addrs().map(|found| found.collect::<Vec<_>>()))
        .await
        .map_err(|_| "Couldn't look up that address.".to_string())?
        .map_err(|_| "Couldn't find that site.".to_string())?;
    if addresses.is_empty() || addresses.iter().any(|address| !is_public(address.ip())) {
        return Err("Local addresses aren't read.".into());
    }
    Ok((host, addresses))
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WebPage {
    pub content_type: String,
    pub text: String,
}

/// One public https page (following up to five redirects, each checked), cut to 2 MB.
#[tauri::command]
#[specta::specta]
pub async fn net_page(url: String) -> Result<WebPage, String> {
    let mut target = Url::parse(url.trim()).map_err(|_| "That isn't a web address.".to_string())?;
    for _ in 0..=5 {
        let (host, addresses) = public_https(&target).await?;
        // Pinned to the addresses just checked; TLS still checks the name.
        let client = builder()
            .timeout(Duration::from_secs(12))
            .redirect(redirect::Policy::none())
            .resolve_to_addrs(&host, &addresses)
            .build()
            .map_err(|error| format!("Hermione couldn't set up a connection: {error}"))?;
        let response = client
            .get(target.clone())
            .header("Accept", "text/html,text/plain")
            .send()
            .await
            .map_err(|error| friendly(error, "The page"))?;
        if response.status().is_redirection() {
            let next = response.headers().get("location").and_then(|value| value.to_str().ok()).ok_or("The page moved without saying where.")?;
            target = target.join(next).map_err(|_| "The page moved to an address that isn't valid.".to_string())?;
            continue;
        }
        if !response.status().is_success() {
            return Err(format!("The page answered {}.", response.status().as_u16()));
        }
        let content_type = response.headers().get("content-type").and_then(|value| value.to_str().ok()).unwrap_or("").to_string();
        if !(content_type.contains("text/html") || content_type.contains("text/plain") || content_type.contains("application/xhtml")) {
            return Err("That page isn't text.".into());
        }
        return Ok(WebPage { content_type, text: body_text(response, PAGE_LIMIT).await? });
    }
    Err("The page redirected too many times.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_addresses_count() {
        for local in ["127.0.0.1", "10.1.2.3", "192.168.1.10", "172.16.0.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:192.168.1.1"] {
            assert!(!is_public(local.parse().unwrap()), "{local} is local");
        }
        for public in ["1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"] {
            assert!(is_public(public.parse().unwrap()), "{public} is public");
        }
    }

    #[test]
    fn pages_must_be_https_and_not_local() {
        tauri::async_runtime::block_on(async {
            assert!(public_https(&Url::parse("http://example.com").unwrap()).await.is_err());
            assert!(public_https(&Url::parse("https://localhost/x").unwrap()).await.is_err());
            assert!(public_https(&Url::parse("https://printer.local/").unwrap()).await.is_err());
            assert!(public_https(&Url::parse("https://127.0.0.1/").unwrap()).await.is_err());
            assert!(public_https(&Url::parse("https://[::1]/").unwrap()).await.is_err());
        });
    }

    /// Needs the internet: `cargo test reads_a_public_page -- --ignored`.
    #[test]
    #[ignore]
    fn reads_a_public_page() {
        let page = tauri::async_runtime::block_on(net_page("https://example.com/".into())).expect("example.com loads");
        assert!(page.content_type.contains("text/html"));
        assert!(page.text.contains("Example Domain"));
    }

    #[test]
    fn model_paths_are_limited() {
        let result = tauri::async_runtime::block_on(net_model("http://127.0.0.1:9".into(), "/admin".into(), None, 1000));
        assert!(result.unwrap_err().contains("only talks"));
    }
}
