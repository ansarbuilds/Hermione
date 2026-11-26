//! Hermione's own models and licences, without Node (B10 in docs/plan.md).
//!
//! Models are listed in a signed manifest, downloaded (resumably, with a
//! SHA-256 check) into the data folder's `models/`, and run with llama.cpp's
//! `llama-server` on 127.0.0.1. The same folder and file names as the Node
//! version, so downloads carry over. Nothing about your work leaves the Mac.
//!
//! Licence keys are read in the shared core (packages/core/src/licence.ts);
//! only their Ed25519 signature is checked here.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use ring::{digest, signature};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Manager, State};

use crate::net_commands::trusted_client;

/// Raw Ed25519 public keys (base64url) for licences and the model list. The
/// same list as `licensePublicKeys` in packages/core/src/licence.ts.
pub const PUBLIC_KEYS: &[&str] = &["7R5shO27kGv2AXgJqw2GgmEwEg4lzN5glZ5rzWAehLo"];

const MANIFEST_URL: &str = "https://github.com/ansarbuilds/Hermione/releases/latest/download/models.json";

/// True when `signature` (base64url) is an Ed25519 signature of `body` by one of `keys`.
pub fn verify_ed25519(body: &[u8], signature: &str, keys: &[&str]) -> bool {
    let Ok(sig) = URL_SAFE_NO_PAD.decode(signature.trim_end_matches('=')) else { return false };
    keys.iter().any(|key| {
        URL_SAFE_NO_PAD
            .decode(key)
            .map(|public| signature::UnparsedPublicKey::new(&signature::ED25519, public).verify(body, &sig).is_ok())
            .unwrap_or(false)
    })
}

/// Is `signature` Hermione's signature of a licence `body`? (The rest of the check is in the core.)
#[tauri::command]
#[specta::specta]
pub fn licence_verify(body: String, signature: String) -> bool {
    verify_ed25519(body.as_bytes(), &signature, PUBLIC_KEYS)
}

// ------------------------------------------------------------------ types

#[derive(Serialize, Deserialize, Type, Clone, Copy, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum ModelKind {
    /// Does app actions.
    Ai,
    /// Was also trained to search the web.
    AiWeb,
}

#[derive(Serialize, Deserialize, Type, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub detail: String,
    pub kind: ModelKind,
    pub file: String,
    pub url: String,
    /// Bytes.
    pub size: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub sha256: Option<String>,
    pub license: String,
    pub min_memory_gb: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub recommended: Option<bool>,
}

#[derive(Serialize, Type, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum ListSource {
    Published,
    Cached,
    BuiltIn,
}

#[derive(Serialize, Type, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum RuntimeSource {
    Bundled,
    Custom,
    Homebrew,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DownloadView {
    pub received: f64,
    pub total: f64,
    pub paused: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub error: Option<String>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ModelEntry {
    pub model: ModelInfo,
    pub installed: bool,
    /// This Mac has enough memory.
    pub fits: bool,
    pub download: Option<DownloadView>,
}

#[derive(Serialize, Type)]
pub struct RuntimeView {
    pub source: RuntimeSource,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ServerView {
    pub running: bool,
    pub model_id: Option<String>,
    pub memory_mb: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub error: Option<String>,
}

/// Settings → Assistant's model list (the same shape as `ModelsView` in apps/web/lib/models.ts).
#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ModelsView {
    pub models: Vec<ModelEntry>,
    pub source: ListSource,
    pub memory_gb: f64,
    pub free_disk_gb: Option<f64>,
    pub runtime: Option<RuntimeView>,
    pub server: ServerView,
}

// ------------------------------------------------------------------ state

#[derive(Default)]
struct Download {
    received: AtomicU64,
    total: AtomicU64,
    done: AtomicBool,
    paused: AtomicBool,
    stop: AtomicBool,
    error: Mutex<Option<String>>,
}

struct Server {
    child: Child,
    url: Option<String>,
    model_id: String,
    stderr: Arc<Mutex<String>>,
}

#[derive(Default)]
struct Inner {
    downloads: HashMap<String, Arc<Download>>,
    server: Option<Server>,
    error: Option<String>,
    list: Option<(Vec<ModelInfo>, ListSource, Instant)>,
}

#[derive(Default)]
pub struct Models(Mutex<Inner>);

impl Models {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Stop the model server (also called when the app quits).
    pub fn stop(&self) {
        if let Some(mut server) = self.lock().server.take() {
            let _ = server.child.kill();
            let _ = server.child.wait();
        }
    }
}

/// Notice a server that exited by itself, and say why.
fn reap(inner: &mut Inner) {
    let exited = match inner.server.as_mut() {
        Some(server) => match server.child.try_wait() {
            Ok(Some(status)) => Some((status, server.stderr.lock().map(|text| text.clone()).unwrap_or_default())),
            _ => None,
        },
        None => None,
    };
    if let Some((status, stderr)) = exited {
        inner.server = None;
        let last = stderr.lines().rev().find(|line| !line.trim().is_empty()).unwrap_or("").to_string();
        inner.error = (!status.success()).then(|| format!("The model stopped ({}). {last}", status.code().unwrap_or(-1)).trim().to_string());
    }
}

// ------------------------------------------------------------------ machine

fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = crate::data_dir(app).ok_or("Hermione couldn't find its data folder.")?.join("models");
    std::fs::create_dir_all(&dir).map_err(|error| format!("Couldn't make the models folder: {error}"))?;
    Ok(dir)
}

/// Total memory in GB (macOS; elsewhere unknown, so every model "fits").
pub(crate) fn memory_gb() -> Option<f64> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let out = Command::new("/usr/sbin/sysctl").args(["-n", "hw.memsize"]).output().ok()?;
    let bytes: f64 = String::from_utf8_lossy(&out.stdout).trim().parse().ok()?;
    Some(bytes / 1e9)
}

/// Free space where the models go, in GB, one decimal.
pub(crate) fn free_disk_gb(dir: &Path) -> Option<f64> {
    let out = Command::new("df").arg("-k").arg(dir).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let available: f64 = text.lines().nth(1)?.split_whitespace().nth(3)?.parse().ok()?;
    Some((available * 1024.0 / 1e9 * 10.0).round() / 10.0)
}

fn fits(model: &ModelInfo, memory: Option<f64>) -> bool {
    memory.is_none_or(|gb| model.min_memory_gb <= gb + 0.5)
}

/// llama-server from a setting, the app bundle, or Homebrew.
pub(crate) fn find_runtime(app: &AppHandle) -> Option<(PathBuf, RuntimeSource)> {
    let mut candidates: Vec<(PathBuf, RuntimeSource)> = Vec::new();
    if let Ok(custom) = std::env::var("HERMIONE_LLAMA_SERVER") {
        candidates.push((PathBuf::from(custom), RuntimeSource::Custom));
    }
    if let Ok(resources) = app.path().resource_dir() {
        candidates.push((resources.join("llama").join("llama-server"), RuntimeSource::Bundled));
    }
    candidates.push((PathBuf::from("/opt/homebrew/bin/llama-server"), RuntimeSource::Homebrew));
    candidates.push((PathBuf::from("/usr/local/bin/llama-server"), RuntimeSource::Homebrew));
    candidates.into_iter().find(|(path, _)| path.is_file())
}

fn process_memory_mb(pid: u32) -> Option<f64> {
    let out = Command::new("ps").args(["-o", "rss=", "-p", &pid.to_string()]).output().ok()?;
    let kb: f64 = String::from_utf8_lossy(&out.stdout).trim().parse().ok()?;
    (kb > 0.0).then(|| (kb / 1024.0).round())
}

// ------------------------------------------------------------------ the list

/// Used when the published list can't be reached (offline, or not published yet).
fn built_in() -> Vec<ModelInfo> {
    vec![ModelInfo {
        id: "hermione-preview-2b".into(),
        name: "Hermione AI preview".into(),
        detail: "Qwen3.5 2B, 4-bit. Until the trained Hermione model ships".into(),
        kind: ModelKind::Ai,
        file: "Qwen3.5-2B-Q4_K_M.gguf".into(),
        url: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf".into(),
        size: 1_280_000_000.0,
        sha256: None,
        license: "Apache-2.0".into(),
        min_memory_gb: 8.0,
        recommended: Some(true),
    }]
}

#[derive(Deserialize)]
struct Signed {
    body: String,
    signature: String,
}

#[derive(Deserialize)]
struct Manifest {
    version: u32,
    models: Vec<ModelInfo>,
}

/// A signed list's models, or None when the signature or shape is wrong.
/// Only https downloads and plain file names are kept.
pub fn read_signed_manifest(text: &str, keys: &[&str]) -> Option<Vec<ModelInfo>> {
    let signed: Signed = serde_json::from_str(text).ok()?;
    if !verify_ed25519(signed.body.as_bytes(), &signed.signature, keys) {
        return None;
    }
    let manifest: Manifest = serde_json::from_slice(&URL_SAFE_NO_PAD.decode(signed.body.trim_end_matches('=')).ok()?).ok()?;
    if manifest.version != 1 {
        return None;
    }
    Some(
        manifest
            .models
            .into_iter()
            .filter(|model| model.url.starts_with("https://") && Path::new(&model.file).file_name().and_then(|name| name.to_str()) == Some(model.file.as_str()))
            .collect(),
    )
}

/// The published list (checked daily), else the last good copy, else built in.
async fn catalog(app: &AppHandle, state: &Models, force: bool) -> Result<(Vec<ModelInfo>, ListSource), String> {
    if let Some((models, source, at)) = state.lock().list.as_ref() {
        if !force && at.elapsed() < Duration::from_secs(86_400) {
            return Ok((models.clone(), *source));
        }
    }
    let dir = models_dir(app)?;
    let cache = dir.join("manifest.json");
    let mut found = None;
    if let Ok(client) = trusted_client(Some(Duration::from_secs(6))) {
        if let Ok(response) = client.get(std::env::var("HERMIONE_MODELS_URL").unwrap_or_else(|_| MANIFEST_URL.into())).send().await {
            if response.status().is_success() {
                if let Ok(text) = response.text().await {
                    if let Some(models) = read_signed_manifest(&text, PUBLIC_KEYS) {
                        let _ = std::fs::write(&cache, &text);
                        found = Some((models, ListSource::Published));
                    }
                }
            }
        }
    }
    let found = found
        .or_else(|| std::fs::read_to_string(&cache).ok().and_then(|text| read_signed_manifest(&text, PUBLIC_KEYS)).map(|models| (models, ListSource::Cached)))
        .unwrap_or_else(|| (built_in(), ListSource::BuiltIn));
    state.lock().list = Some((found.0.clone(), found.1, Instant::now()));
    Ok(found)
}

/// The model asked for, else the recommended one that fits, else any that fits.
async fn find_model(app: &AppHandle, state: &Models, id: Option<&str>) -> Result<ModelInfo, String> {
    let (models, _) = catalog(app, state, false).await?;
    let memory = memory_gb();
    models
        .iter()
        .find(|model| Some(model.id.as_str()) == id)
        .or_else(|| models.iter().find(|model| model.recommended == Some(true) && fits(model, memory)))
        .or_else(|| models.iter().find(|model| fits(model, memory)))
        .or_else(|| models.first())
        .cloned()
        .ok_or_else(|| "There are no models to choose from.".to_string())
}

fn file_for(dir: &Path, model: &ModelInfo) -> PathBuf {
    dir.join(Path::new(&model.file).file_name().unwrap_or_default())
}

fn part_for(dir: &Path, model: &ModelInfo) -> PathBuf {
    let mut name = file_for(dir, model).into_os_string();
    name.push(".part");
    PathBuf::from(name)
}

// ------------------------------------------------------------------ commands

/// The models, what's downloaded or downloading, and whether one is running.
#[tauri::command]
#[specta::specta]
pub async fn models_view(app: AppHandle, state: State<'_, Models>, refresh: bool) -> Result<ModelsView, String> {
    let (models, source) = catalog(&app, &state, refresh).await?;
    let dir = models_dir(&app)?;
    let memory = memory_gb();
    let mut inner = state.lock();
    reap(&mut inner);
    let entries = models
        .into_iter()
        .map(|model| {
            let installed = file_for(&dir, &model).is_file();
            let part = if installed { 0 } else { std::fs::metadata(part_for(&dir, &model)).map(|meta| meta.len()).unwrap_or(0) };
            let download = match inner.downloads.get(&model.id) {
                Some(d) if !d.done.load(Ordering::SeqCst) || d.paused.load(Ordering::SeqCst) || d.error.lock().map(|e| e.is_some()).unwrap_or(false) => Some(DownloadView {
                    received: d.received.load(Ordering::SeqCst) as f64,
                    total: d.total.load(Ordering::SeqCst) as f64,
                    paused: d.paused.load(Ordering::SeqCst),
                    error: d.error.lock().ok().and_then(|e| e.clone()),
                }),
                _ if part > 0 => Some(DownloadView { received: part as f64, total: model.size, paused: true, error: None }),
                _ => None,
            };
            ModelEntry { fits: fits(&model, memory), installed, download, model }
        })
        .collect();
    let server = match inner.server.as_ref() {
        Some(server) => ServerView { running: server.url.is_some(), model_id: Some(server.model_id.clone()), memory_mb: process_memory_mb(server.child.id()), error: None },
        None => ServerView { running: false, model_id: None, memory_mb: None, error: inner.error.clone() },
    };
    drop(inner);
    Ok(ModelsView {
        models: entries,
        source,
        memory_gb: memory.map(f64::round).unwrap_or(0.0),
        free_disk_gb: free_disk_gb(&dir),
        runtime: find_runtime(&app).map(|(_, source)| RuntimeView { source }),
        server,
    })
}

/// Start or resume a download in the background; poll `models_view` for progress.
#[tauri::command]
#[specta::specta]
pub async fn model_download(app: AppHandle, state: State<'_, Models>, id: String) -> Result<(), String> {
    let model = find_model(&app, &state, Some(&id)).await?;
    if model.id != id {
        return Err("That model isn't in the list any more.".into());
    }
    if let Some(gb) = memory_gb().filter(|gb| model.min_memory_gb > gb + 0.5) {
        return Err(format!("{} needs {} GB of memory; this Mac has {} GB.", model.name, model.min_memory_gb, gb.round()));
    }
    let dir = models_dir(&app)?;
    let already = std::fs::metadata(part_for(&dir, &model)).map(|meta| meta.len()).unwrap_or(0);
    let need = (model.size - already as f64) / 1e9 + 0.5;
    if let Some(free) = free_disk_gb(&dir).filter(|free| *free < need) {
        return Err(format!("Not enough free space: {} needs about {need:.1} GB and {free} GB is free.", model.name));
    }
    let download = Arc::new(Download::default());
    {
        let mut inner = state.lock();
        if inner.downloads.get(&model.id).is_some_and(|d| !d.done.load(Ordering::SeqCst)) {
            return Ok(());
        }
        download.received.store(already, Ordering::SeqCst);
        download.total.store(model.size as u64, Ordering::SeqCst);
        inner.downloads.insert(model.id.clone(), download.clone());
    }
    tauri::async_runtime::spawn(async move {
        let result = fetch_model(&dir, &model, &download).await;
        download.done.store(true, Ordering::SeqCst);
        match result {
            Ok(()) => {
                if let Some(state) = app.try_state::<Models>() {
                    state.lock().downloads.remove(&model.id);
                }
            }
            Err(error) if !download.paused.load(Ordering::SeqCst) => {
                if let Ok(mut slot) = download.error.lock() {
                    *slot = Some(error);
                }
            }
            Err(_) => {}
        }
    });
    Ok(())
}

/// Download into `<file>.part`, continuing a partial file with an HTTP range,
/// check the SHA-256 when the list gives one, then rename into place.
async fn fetch_model(dir: &Path, model: &ModelInfo, progress: &Download) -> Result<(), String> {
    let part = part_for(dir, model);
    let already = std::fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0);
    // Hash what's already there, then carry on from where it stopped.
    let mut hash = digest::Context::new(&digest::SHA256);
    if already > 0 {
        let mut file = std::fs::File::open(&part).map_err(|error| error.to_string())?;
        let mut buffer = vec![0; 1 << 20];
        loop {
            let read = file.read(&mut buffer).map_err(|error| error.to_string())?;
            if read == 0 {
                break;
            }
            hash.update(&buffer[..read]);
        }
    }
    let client = trusted_client(None)?;
    let mut request = client.get(&model.url);
    if already > 0 {
        request = request.header("Range", format!("bytes={already}-"));
    }
    let mut response = request.send().await.map_err(|error| format!("The download couldn't start: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("The download server answered {}.", response.status().as_u16()));
    }
    let resumed = response.status().as_u16() == 206;
    if !resumed && already > 0 {
        // The server ignored the range: start over.
        hash = digest::Context::new(&digest::SHA256);
        progress.received.store(0, Ordering::SeqCst);
    }
    if let Some(length) = response.content_length() {
        progress.total.store(length + if resumed { already } else { 0 }, Ordering::SeqCst);
    }
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(resumed)
        .truncate(!resumed)
        .open(&part)
        .map_err(|error| format!("Couldn't write the model file: {error}"))?;
    while let Some(chunk) = response.chunk().await.map_err(|error| format!("The download stopped: {error}"))? {
        if progress.stop.load(Ordering::SeqCst) {
            return Err("Download cancelled.".into());
        }
        file.write_all(&chunk).map_err(|error| format!("Couldn't write the model file: {error}"))?;
        hash.update(&chunk);
        progress.received.fetch_add(chunk.len() as u64, Ordering::SeqCst);
    }
    file.sync_all().map_err(|error| error.to_string())?;
    drop(file);
    let sum: String = hash.finish().as_ref().iter().map(|byte| format!("{byte:02x}")).collect();
    if model.sha256.as_deref().is_some_and(|expected| !expected.eq_ignore_ascii_case(&sum)) {
        let _ = std::fs::remove_file(&part);
        return Err("The download was damaged (checksum mismatch). Try again.".into());
    }
    std::fs::rename(&part, file_for(dir, model)).map_err(|error| error.to_string())
}

/// Stop for now; the partial file stays so Download continues from there.
#[tauri::command]
#[specta::specta]
pub fn model_pause(state: State<'_, Models>, id: String) {
    if let Some(download) = state.lock().downloads.get(&id) {
        download.paused.store(true, Ordering::SeqCst);
        download.stop.store(true, Ordering::SeqCst);
    }
}

#[tauri::command]
#[specta::specta]
pub async fn model_cancel(app: AppHandle, state: State<'_, Models>, id: String) -> Result<(), String> {
    let model = find_model(&app, &state, Some(&id)).await?;
    if let Some(download) = state.lock().downloads.remove(&id) {
        download.stop.store(true, Ordering::SeqCst);
    }
    let _ = std::fs::remove_file(part_for(&models_dir(&app)?, &model));
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn model_remove(app: AppHandle, state: State<'_, Models>, id: String) -> Result<(), String> {
    let model = find_model(&app, &state, Some(&id)).await?;
    if state.lock().server.as_ref().is_some_and(|server| server.model_id == model.id) {
        state.stop();
    }
    if let Some(download) = state.lock().downloads.remove(&model.id) {
        download.stop.store(true, Ordering::SeqCst);
    }
    let dir = models_dir(&app)?;
    let _ = std::fs::remove_file(file_for(&dir, &model));
    let _ = std::fs::remove_file(part_for(&dir, &model));
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn model_stop(state: State<'_, Models>) {
    state.stop();
}

/// The address of a running llama-server for this model, starting one if needed.
#[tauri::command]
#[specta::specta]
pub async fn model_start(app: AppHandle, state: State<'_, Models>, id: Option<String>) -> Result<String, String> {
    let model = find_model(&app, &state, id.as_deref()).await?;
    {
        let mut inner = state.lock();
        reap(&mut inner);
        if let Some(url) = inner.server.as_ref().filter(|server| server.model_id == model.id).and_then(|server| server.url.clone()) {
            return Ok(url);
        }
    }
    state.stop();
    let (runtime, _) = find_runtime(&app).ok_or("This build of Hermione doesn't include the model runtime. Install it with `brew install llama.cpp`, or update Hermione.")?;
    let file = file_for(&models_dir(&app)?, &model);
    if !file.is_file() {
        return Err(format!("Download {} first, in Settings → Assistant.", model.name));
    }
    let port = TcpListener::bind("127.0.0.1:0").and_then(|listener| listener.local_addr()).map_err(|_| "No free port for the model.".to_string())?.port();
    let mut child = Command::new(&runtime)
        .arg("-m")
        .arg(&file)
        .args(["--jinja", "--host", "127.0.0.1", "--port", &port.to_string(), "-c", "8192", "--no-webui"])
        // The bundled libraries sit next to the binary.
        .current_dir(runtime.parent().unwrap_or(Path::new("/")))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("The model failed to start: {error}"))?;
    let stderr = Arc::new(Mutex::new(String::new()));
    if let Some(pipe) = child.stderr.take() {
        let sink = stderr.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(pipe).lines().map_while(Result::ok) {
                if let Ok(mut text) = sink.lock() {
                    text.push_str(&line);
                    text.push('\n');
                    let excess = text.len().saturating_sub(2000);
                    if excess > 0 {
                        let cut = text.char_indices().map(|(i, _)| i).find(|&i| i >= excess).unwrap_or(text.len());
                        text.drain(..cut);
                    }
                }
            }
        });
    }
    {
        let mut inner = state.lock();
        inner.error = None;
        inner.server = Some(Server { child, url: None, model_id: model.id.clone(), stderr });
    }
    let url = format!("http://127.0.0.1:{port}");
    let client = trusted_client(Some(Duration::from_secs(1)))?;
    // Loading a 1–2 GB model takes a few seconds.
    for _ in 0..120 {
        {
            let mut inner = state.lock();
            reap(&mut inner);
            if inner.server.is_none() {
                return Err(inner.error.clone().unwrap_or_else(|| "The model failed to start.".into()));
            }
        }
        if client.get(format!("{url}/health")).send().await.is_ok_and(|response| response.status().is_success()) {
            if let Some(server) = state.lock().server.as_mut() {
                server.url = Some(url.clone());
            }
            return Ok(url);
        }
        tokio_sleep(Duration::from_millis(500)).await;
    }
    state.stop();
    Err("The model took too long to start.".into())
}

async fn tokio_sleep(duration: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(duration)).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_match_the_core() {
        let core = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../packages/core/src/licence.ts")).expect("core licence file");
        for key in PUBLIC_KEYS {
            assert!(core.contains(key), "{key} is in packages/core/src/licence.ts");
        }
    }

    #[test]
    fn unsigned_lists_and_signatures_are_refused() {
        assert!(read_signed_manifest("not json", PUBLIC_KEYS).is_none());
        assert!(read_signed_manifest(r#"{"body":"e30","signature":"AAAA"}"#, PUBLIC_KEYS).is_none());
        assert!(!licence_verify("e30".into(), "not-a-signature".into()));
    }

    #[test]
    fn a_signed_list_keeps_only_safe_entries() {
        use ring::rand::SystemRandom;
        use ring::signature::{Ed25519KeyPair, KeyPair};
        let pkcs8 = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
        let pair = Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();
        let public = URL_SAFE_NO_PAD.encode(pair.public_key().as_ref());
        let model = |id: &str, url: &str, file: &str| {
            format!(r#"{{"id":"{id}","name":"M","detail":"","kind":"ai","file":"{file}","url":"{url}","size":1,"license":"Apache-2.0","minMemoryGb":8}}"#)
        };
        let manifest = format!(
            r#"{{"version":1,"updated":"2026-11-26","models":[{},{},{}]}}"#,
            model("ok", "https://example.com/m.gguf", "m.gguf"),
            model("http", "http://example.com/m.gguf", "m.gguf"),
            model("path", "https://example.com/m.gguf", "../../evil")
        );
        let body = URL_SAFE_NO_PAD.encode(manifest);
        let signed = format!(r#"{{"body":"{body}","signature":"{}"}}"#, URL_SAFE_NO_PAD.encode(pair.sign(body.as_bytes()).as_ref()));
        let models = read_signed_manifest(&signed, &[public.as_str()]).expect("signed list reads");
        assert_eq!(models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["ok"]);
        assert!(read_signed_manifest(&signed, PUBLIC_KEYS).is_none(), "another key's list is refused");
    }
}
