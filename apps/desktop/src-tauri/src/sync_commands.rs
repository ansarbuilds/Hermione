//! Sync in the desktop app (E13 and E8 in docs/plan.md): the engine from
//! `hermione-sync`, a relay reached over HTTPS, keys in the keychain, and a
//! loop that syncs every half minute and whenever the page asks.
//!
//! What's kept where:
//! - the keys: in the keychain (`keychain.rs`), never in the data folder;
//! - the documents, the engine's state and the envelope log: `sync/` in the
//!   data folder, written whole each time (temporary file, then rename);
//! - the workspace: the same `workspace.json` the app reads and writes. Sync
//!   reads it, and writes it back (with a higher revision, so open windows
//!   reload) only when another device changed something.
//!
//! Attachments (E10): the loop uploads each file added here, and a file
//! another device added is fetched when it's opened
//! ([`sync_fetch_attachment`]). Once a day the engine deletes attachments
//! nothing uses any more from the relay, 30 days after they were last used.
//!
//! Wi-Fi sync (E7) runs next to the relay loop while sync is on: a beacon
//! every few seconds, a listener for the vault's other devices, and an
//! exchange with each one found, so devices on the same network keep each
//! other current with no internet. What they swap still reaches the relay
//! from the device that wrote it, once it's back online.

use std::collections::{BTreeMap, HashMap};
use std::net::{SocketAddr, TcpListener, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use hermione_sync::engine::{self, Engine, EngineError, Joining, NearbyOffer, Reply, Secrets, Transport};
use hermione_sync::envelope::DeviceId;
use hermione_sync::nearby::{self, Beacon, Exchanged};
use hermione_sync::keys::RecoveryPhrase;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use tauri::{AppHandle, Manager, State};

use crate::keychain;
use crate::store_commands::DataStore;

/// How often the loop syncs while the app is open.
const EVERY: Duration = Duration::from_secs(30);
/// How often this device says it's here and listens for the others.
const BEACON_EVERY: Duration = Duration::from_secs(5);
/// The least time between two Wi-Fi exchanges with the same device.
const NEARBY_EVERY: Duration = Duration::from_secs(10);
/// A device whose id is lower connects; this long without an exchange, the
/// other one does too (in case beacons only get through one way).
const NEARBY_FALLBACK: Duration = Duration::from_secs(45);
/// How long a device counts as nearby after the last exchange with it.
const NEARBY_FRESH: Duration = Duration::from_secs(60);

/// The relay over HTTPS. Engine calls run on their own thread, so each call
/// waits on the async client here.
struct Http {
    base: String,
}

impl Transport for Http {
    fn call(&self, method: &str, path: &str, token: Option<&str>, body: Vec<u8>) -> Result<Reply, String> {
        let client = crate::net_commands::trusted_client(Some(Duration::from_secs(60)))?;
        let method = reqwest::Method::from_bytes(method.as_bytes()).map_err(|error| error.to_string())?;
        let url = format!("{}{path}", self.base);
        let json = body.first() == Some(&b'{');
        tauri::async_runtime::block_on(async move {
            let mut request = client.request(method, &url).body(body);
            request = request.header("content-type", if json { "application/json" } else { "application/octet-stream" });
            if let Some(token) = token {
                request = request.bearer_auth(token);
            }
            let response = request.send().await.map_err(|error| {
                if error.is_connect() || error.is_timeout() {
                    "the sync server didn't answer".to_string()
                } else {
                    error.to_string()
                }
            })?;
            let status = response.status().as_u16();
            let headers = response
                .headers()
                .iter()
                .map(|(name, value)| (name.as_str().to_string(), value.to_str().unwrap_or("").to_string()))
                .collect();
            let body = response.bytes().await.map_err(|error| error.to_string())?.to_vec();
            Ok(Reply { status, body, headers })
        })
    }
}

/// The app's attachment files, for the engine to upload.
struct DiskFiles<'a> {
    app: &'a AppHandle,
}

impl engine::Files for DiskFiles<'_> {
    fn read(&self, id: &str) -> Option<Vec<u8>> {
        let state = self.app.state::<DataStore>();
        crate::store_commands::read_file(self.app, &state, id).ok().flatten()
    }
}

/// What the status icon and the settings screen show.
#[derive(Clone, Serialize, Type, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    /// "off", "syncing", "synced", "offline", "error" or "removed".
    pub state: String,
    /// Changes made here that haven't reached the relay yet.
    pub waiting: u32,
    /// Seconds since 1970.
    pub last_synced_at: Option<f64>,
    pub error: Option<String>,
    pub relay: Option<String>,
    pub device_name: Option<String>,
    /// Pages written on two devices at once in the last sync.
    pub conflicts: u32,
    /// A device being added, or this device joining, is waiting on the other side.
    pub pairing: bool,
    /// Devices of this vault synced with over Wi-Fi in the last minute.
    pub nearby: u32,
}

#[derive(Default)]
struct Inner {
    engine: Option<Engine>,
    joining: Option<Joining>,
}

#[derive(Default)]
pub struct Sync {
    inner: Arc<Mutex<Inner>>,
    status: Arc<Mutex<SyncStatus>>,
    /// When the loop last ran, so "sync now" and the timer don't pile up.
    last_run: Arc<Mutex<Option<Instant>>>,
    /// Held for a whole round, relay or Wi-Fi, so two rounds don't both
    /// read the file, sync and write it at once.
    round: Arc<Mutex<()>>,
    /// When this device last exchanged with each nearby device.
    nearby: Arc<Mutex<HashMap<DeviceId, Instant>>>,
}

#[derive(Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncInvite {
    pub link: String,
    pub qr_svg: String,
    /// Seconds since 1970.
    pub expires: f64,
}

#[derive(Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncAnswer {
    pub name: String,
    pub code: String,
}

#[derive(Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncDevice {
    pub id: String,
    pub name: String,
    pub added_at: f64,
    pub last_seen_at: Option<f64>,
    pub removed: bool,
    pub this_device: bool,
}

fn sync_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::data_dir(app).ok_or("Hermione couldn't find its data folder.")?.join("sync"))
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let temp = path.with_extension("tmp");
    std::fs::write(&temp, bytes).map_err(|error| format!("Couldn't save sync data: {error}"))?;
    std::fs::rename(&temp, path).map_err(|error| format!("Couldn't save sync data: {error}"))
}

/// Documents as one file: for each, a name length, the name, a length, the bytes.
fn pack(documents: &BTreeMap<String, Vec<u8>>) -> Vec<u8> {
    let mut out = Vec::new();
    for (name, bytes) in documents {
        out.extend_from_slice(&(name.len() as u32).to_be_bytes());
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
        out.extend_from_slice(bytes);
    }
    out
}

fn unpack(mut bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let mut out = BTreeMap::new();
    let take = |bytes: &mut &[u8]| -> Option<Vec<u8>> {
        let len = u32::from_be_bytes(bytes.get(..4)?.try_into().ok()?) as usize;
        let item = bytes.get(4..4 + len)?.to_vec();
        *bytes = &bytes[4 + len..];
        Some(item)
    };
    while let (Some(name), Some(doc)) = (take(&mut bytes), take(&mut bytes)) {
        if let Ok(name) = String::from_utf8(name) {
            out.insert(name, doc);
        }
    }
    out
}

fn save_engine(app: &AppHandle, engine: &mut Engine) -> Result<(), String> {
    let dir = sync_dir(app)?;
    std::fs::create_dir_all(&dir).map_err(|error| format!("Couldn't make the sync folder: {error}"))?;
    let (documents, log) = engine.documents();
    write_atomic(&dir.join("documents.bin"), &pack(&documents))?;
    write_atomic(&dir.join("log.bin"), &log)?;
    write_atomic(&dir.join("state.json"), engine.state().to_string().as_bytes())?;
    keychain::save(&keychain::vault_keys(&engine::hex(&engine.vault)), &engine.secrets().to_bytes())
}

/// The engine as this device left it, if sync is on.
fn load_engine(app: &AppHandle) -> Result<Option<Engine>, String> {
    let dir = sync_dir(app)?;
    let Ok(state) = std::fs::read_to_string(dir.join("state.json")) else {
        return Ok(None);
    };
    let state: Value = serde_json::from_str(&state).map_err(|error| format!("The sync state is unreadable: {error}"))?;
    let vault = state["vault"].as_str().unwrap_or_default();
    let secrets = keychain::load(&keychain::vault_keys(vault))?
        .and_then(|bytes| Secrets::from_bytes(&bytes))
        .ok_or("This device's sync keys aren't in the keychain. Turn sync off and join again.")?;
    let documents = unpack(&std::fs::read(dir.join("documents.bin")).unwrap_or_default());
    let log = std::fs::read(dir.join("log.bin")).unwrap_or_default();
    Engine::load(&state, &documents, &log, secrets).map(Some).map_err(|error| error.to_string())
}

/// The workspace file as the app last saved it.
fn read_store(app: &AppHandle) -> Result<Value, String> {
    let state = app.state::<DataStore>();
    let text = crate::store_commands::read_doc(app, &state, "workspace")?
        .ok_or("Open Hermione once before turning sync on, so there is a workspace to sync.")?;
    serde_json::from_str(&text).map_err(|error| format!("The workspace file is unreadable: {error}"))
}

/// Write what sync brought in, unless the app saved meanwhile (the next round merges that).
fn write_store(app: &AppHandle, read_revision: Option<i64>, store: &Value) -> Result<bool, String> {
    let state = app.state::<DataStore>();
    crate::store_commands::update_doc(app, &state, "workspace", |current| {
        let now: Option<i64> = current.and_then(|text| serde_json::from_str::<Value>(text).ok()).and_then(|value| value["revision"].as_i64());
        (now == read_revision).then(|| serde_json::to_string_pretty(store).unwrap_or_default())
    })
}

fn set_status(sync: &Sync, change: impl FnOnce(&mut SyncStatus)) {
    let mut status = sync.status.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    change(&mut status);
}

/// One round: send, receive, write. Runs on the caller's thread.
fn run_once(app: &AppHandle, sync: &Sync) {
    let _round = sync.round.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut inner = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if inner.engine.is_none() {
        match load_engine(app) {
            Ok(engine) => inner.engine = engine,
            Err(error) => {
                set_status(sync, |status| {
                    status.state = "error".into();
                    status.error = Some(error);
                });
                return;
            }
        }
    }
    let Some(engine) = inner.engine.as_mut() else {
        set_status(sync, |status| *status = SyncStatus { state: "off".into(), ..Default::default() });
        return;
    };
    set_status(sync, |status| {
        status.state = "syncing".into();
        status.relay = Some(engine.relay.clone());
        status.device_name = Some(engine.name.clone());
    });
    let store = match read_store(app) {
        Ok(store) => store,
        Err(error) => {
            set_status(sync, |status| {
                status.state = "error".into();
                status.error = Some(error);
            });
            return;
        }
    };
    let transport = Http { base: engine.relay.clone() };
    let result = engine.sync_files(&transport, &store, &DiskFiles { app });
    let waiting = engine.waiting(&store) as u32;
    match result {
        Ok(synced) => {
            let mut error = None;
            if let Some(next) = &synced.store {
                match write_store(app, store["revision"].as_i64(), next) {
                    Ok(true) => engine.written(next),
                    Ok(false) => {}
                    Err(message) => error = Some(message),
                }
            }
            if let Err(message) = save_engine(app, engine) {
                error = Some(message);
            }
            if error.is_none() {
                error = synced.attachment_error.clone();
            }
            set_status(sync, |status| {
                status.state = if error.is_some() { "error".into() } else { "synced".into() };
                status.error = error;
                status.waiting = 0;
                status.conflicts = synced.conflicts as u32;
                status.last_synced_at = engine.last_synced.map(|at| at as f64);
            });
        }
        Err(EngineError::Offline(why)) => {
            let _ = save_engine(app, engine);
            set_status(sync, |status| {
                status.state = "offline".into();
                status.error = Some(why);
                status.waiting = waiting;
            });
        }
        Err(EngineError::Removed) => set_status(sync, |status| {
            status.state = "removed".into();
            status.error = Some("This device was removed from sync on another device. Turn sync off here to keep working on your own copy.".into());
        }),
        Err(error) => set_status(sync, |status| {
            status.state = "error".into();
            status.error = Some(error.to_string());
            status.waiting = waiting;
        }),
    }
}

/// How many devices this one synced with over Wi-Fi lately.
fn nearby_count(sync: &Sync) -> u32 {
    let seen = sync.nearby.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    seen.values().filter(|at| at.elapsed() < NEARBY_FRESH).count() as u32
}

/// One Wi-Fi round with a device: seal, swap envelopes (with the engine let
/// go meanwhile), merge, write. `run` is the connecting or the answering side.
fn nearby_round(app: &AppHandle, sync: &Sync, run: impl FnOnce(&NearbyOffer) -> nearby::Result<Exchanged>) {
    let (offer, store, vault) = {
        let mut inner = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let Some(engine) = inner.engine.as_mut() else { return };
        let Ok(store) = read_store(app) else { return };
        let Ok(offer) = engine.nearby_offer(&store) else { return };
        (offer, store, engine.vault)
    };
    let got = match run(&offer) {
        Ok(got) => got,
        Err(error) => {
            eprintln!("Wi-Fi sync didn't go through: {error}");
            return;
        }
    };
    let mut inner = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    // Sync was turned off, or another vault joined, while the network talked.
    let Some(engine) = inner.engine.as_mut().filter(|engine| engine.vault == vault) else { return };
    match engine.nearby_take(&store, &got.received) {
        Ok(synced) => {
            if let Some(next) = &synced.store {
                if let Ok(true) = write_store(app, store["revision"].as_i64(), next) {
                    engine.written(next);
                }
            }
            if let Err(message) = save_engine(app, engine) {
                eprintln!("{message}");
            }
            if synced.conflicts > 0 {
                set_status(sync, |status| status.conflicts = synced.conflicts as u32);
            }
        }
        Err(error) => eprintln!("Couldn't merge what came over Wi-Fi: {error}"),
    }
    drop(inner);
    sync.nearby.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).insert(got.peer, Instant::now());
    let count = nearby_count(sync);
    set_status(sync, |status| status.nearby = count);
}

/// Answer each device that connects, on a thread of its own.
fn nearby_listen(app: AppHandle, listener: TcpListener) {
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        let app = app.clone();
        std::thread::spawn(move || {
            let sync = app.state::<Sync>();
            // Busy with another round (perhaps connecting to this very
            // device): turn it away at once rather than keep it waiting.
            let Ok(_round) = sync.round.try_lock() else { return };
            nearby_round(&app, &sync, |offer| offer.answer(stream));
        });
    }
}

/// Beacons out, beacons in, and an exchange with each device heard.
fn nearby_beacons(app: AppHandle, port: u16) {
    let Ok(send) = UdpSocket::bind(("0.0.0.0", 0)) else { return };
    // Another copy of Hermione may hold the port: then this one only announces.
    let hear = UdpSocket::bind(("0.0.0.0", nearby::BEACON_PORT)).ok();
    let mut buffer = [0u8; 256];
    let mut first_heard: HashMap<DeviceId, Instant> = HashMap::new();
    loop {
        let sync = app.state::<Sync>();
        let id = sync.inner.lock().ok().and_then(|inner| inner.engine.as_ref().map(Engine::nearby_id));
        let Some(id) = id else {
            std::thread::sleep(BEACON_EVERY);
            continue;
        };
        if let Some(beacon) = id.beacon(port) {
            let _ = nearby::announce(&send, &beacon);
        }
        let Some(hear) = &hear else {
            std::thread::sleep(BEACON_EVERY);
            continue;
        };
        let until = Instant::now() + BEACON_EVERY;
        let mut heard: Vec<(DeviceId, SocketAddr)> = Vec::new();
        while let Some(left) = until.checked_duration_since(Instant::now()).filter(|left| !left.is_zero()) {
            let _ = hear.set_read_timeout(Some(left));
            let Ok((len, from)) = hear.recv_from(&mut buffer) else { break };
            if let Some(beacon) = Beacon::parse(&buffer[..len]) {
                if id.knows(&beacon) && !heard.iter().any(|(device, _)| *device == beacon.device) {
                    heard.push((beacon.device, SocketAddr::new(from.ip(), beacon.port)));
                }
            }
        }
        for (peer, address) in heard {
            let last = sync.nearby.lock().ok().and_then(|seen| seen.get(&peer).map(Instant::elapsed));
            let heard_for = first_heard.entry(peer).or_insert_with(Instant::now).elapsed();
            // The lower id connects; the other waits, in case beacons only get through one way.
            let due = if id.me < peer {
                last.is_none_or(|since| since >= NEARBY_EVERY)
            } else {
                last.unwrap_or(heard_for) >= NEARBY_FALLBACK
            };
            if due {
                let _round = sync.round.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                nearby_round(&app, &sync, |offer| offer.connect(address));
            }
        }
        let count = nearby_count(&sync);
        set_status(&sync, |status| status.nearby = count);
    }
}

/// Start the loop at launch. It does nothing until sync is on.
pub fn start(app: &AppHandle) {
    match TcpListener::bind(("0.0.0.0", 0)).and_then(|listener| Ok((listener.local_addr()?.port(), listener))) {
        Ok((port, listener)) => {
            let listening = app.clone();
            std::thread::spawn(move || nearby_listen(listening, listener));
            let beaconing = app.clone();
            std::thread::spawn(move || nearby_beacons(beaconing, port));
        }
        Err(error) => eprintln!("Wi-Fi sync is off: {error}"),
    }
    let app = app.clone();
    std::thread::spawn(move || loop {
        let sync = app.state::<Sync>();
        let due = sync.last_run.lock().map(|last| last.is_none_or(|at| at.elapsed() >= EVERY)).unwrap_or(true);
        if due {
            *sync.last_run.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
            run_once(&app, &sync);
        }
        std::thread::sleep(Duration::from_secs(1));
    });
}

/// Run `work` with the engine on a thread of its own, then save it.
async fn with_engine<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&mut Engine, &Http, &AppHandle) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let sync = app.state::<Sync>();
        let mut inner = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if inner.engine.is_none() {
            inner.engine = load_engine(&app)?;
        }
        let engine = inner.engine.as_mut().ok_or("Sync isn't on.")?;
        let transport = Http { base: engine.relay.clone() };
        let out = work(engine, &transport, &app)?;
        save_engine(&app, engine)?;
        Ok(out)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn clean_relay(relay: &str) -> Result<String, String> {
    let relay = relay.trim().trim_end_matches('/');
    let url = reqwest::Url::parse(relay).map_err(|_| "That sync server address isn't a web address.".to_string())?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err("Use an https:// address for the sync server (http:// only for this Mac).".into());
    }
    Ok(relay.to_string())
}

fn written_after(app: &AppHandle, engine: &mut Engine, synced: engine::Synced, read: Option<i64>) -> Result<(), String> {
    if let Some(next) = synced.store {
        if write_store(app, read, &next)? {
            engine.written(&next);
        }
    }
    Ok(())
}

fn begin(app: &AppHandle, engine: Engine) -> Result<(), String> {
    let sync = app.state::<Sync>();
    let mut inner = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut engine = engine;
    save_engine(app, &mut engine)?;
    inner.engine = Some(engine);
    drop(inner);
    // The loop picks it up at once.
    *sync.last_run.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn sync_status(sync: State<Sync>) -> SyncStatus {
    let inner = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut status = sync.status.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
    if status.state.is_empty() {
        status.state = "off".into();
    }
    status.pairing = inner.joining.is_some();
    status
}

/// Sync now (the status icon's menu, or after a save).
#[tauri::command]
#[specta::specta]
pub async fn sync_now(app: AppHandle) -> Result<SyncStatus, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let sync = handle.state::<Sync>();
        *sync.last_run.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
        run_once(&handle, &sync);
    })
    .await
    .map_err(|error| error.to_string())?;
    Ok(sync_status(app.state::<Sync>()))
}

/// Turn sync on with this Mac's data as the start. Returns the recovery phrase, shown once.
#[tauri::command]
#[specta::specta]
pub async fn sync_create(app: AppHandle, relay: String, name: String, token: Option<String>) -> Result<Vec<String>, String> {
    let relay = clean_relay(&relay)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if handle.state::<Sync>().inner.lock().map(|inner| inner.engine.is_some()).unwrap_or(false) || load_engine(&handle)?.is_some() {
            return Err("Sync is already on.".to_string());
        }
        let store = read_store(&handle)?;
        let transport = Http { base: relay.clone() };
        let token = token.filter(|token| !token.trim().is_empty());
        let (engine, phrase) = Engine::create(&transport, &relay, name.trim(), &store, token.as_deref().map(str::trim)).map_err(|error| error.to_string())?;
        let words = phrase.words().to_vec();
        begin(&handle, engine)?;
        Ok(words)
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Show an invite for a new device: the link and its QR code.
#[tauri::command]
#[specta::specta]
pub async fn sync_invite(app: AppHandle) -> Result<SyncInvite, String> {
    with_engine(app, |engine, transport, _| {
        let (link, qr_svg, expires) = engine.invite(transport).map_err(|error| error.to_string())?;
        Ok(SyncInvite { link, qr_svg, expires: expires as f64 })
    })
    .await
}

/// Whether the new device has answered: its name and the code to compare.
#[tauri::command]
#[specta::specta]
pub async fn sync_invite_answer(app: AppHandle) -> Result<Option<SyncAnswer>, String> {
    with_engine(app, |engine, transport, _| {
        Ok(engine.invite_answer(transport).map_err(|error| error.to_string())?.map(|(name, code)| SyncAnswer { name, code }))
    })
    .await
}

/// The codes matched: let the new device in.
#[tauri::command]
#[specta::specta]
pub async fn sync_invite_confirm(app: AppHandle) -> Result<(), String> {
    with_engine(app, |engine, transport, app| {
        let store = read_store(app)?;
        let synced = engine.invite_confirm(transport, &store).map_err(|error| error.to_string())?;
        written_after(app, engine, synced, store["revision"].as_i64())
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn sync_invite_cancel(app: AppHandle) -> Result<(), String> {
    with_engine(app, |engine, _, _| {
        engine.cancel_invite();
        Ok(())
    })
    .await
}

/// On a new device: answer an invite link. Returns the code to compare.
#[tauri::command]
#[specta::specta]
pub async fn sync_join(app: AppHandle, link: String, name: String) -> Result<String, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if load_engine(&handle)?.is_some() {
            return Err("Sync is already on. Turn it off first to join another vault.".to_string());
        }
        let relay = hermione_sync::pairing::Invite::parse(link.trim()).map_err(|error| error.to_string())?.relay;
        let transport = Http { base: clean_relay(&relay)? };
        let joining = Joining::start(&transport, link.trim(), name.trim()).map_err(|error| error.to_string())?;
        let code = joining.code.clone();
        handle.state::<Sync>().inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).joining = Some(joining);
        Ok(code)
    })
    .await
    .map_err(|error| error.to_string())?
}

/// On a new device: whether the other device let it in yet. True once joined.
#[tauri::command]
#[specta::specta]
pub async fn sync_join_finish(app: AppHandle) -> Result<bool, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let sync = handle.state::<Sync>();
        let joining = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).joining.take().ok_or("No join is waiting.")?;
        let transport = Http { base: clean_relay(joining.relay())? };
        match joining.finish(&transport) {
            Ok(Ok(engine)) => {
                begin(&handle, engine)?;
                Ok(true)
            }
            Ok(Err(still)) => {
                sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).joining = Some(still);
                Ok(false)
            }
            Err(error) => Err(error.to_string()),
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
#[specta::specta]
pub fn sync_join_cancel(sync: State<Sync>) {
    sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).joining = None;
}

/// Join with the twelve words when no other device is at hand.
#[tauri::command]
#[specta::specta]
pub async fn sync_recover(app: AppHandle, relay: String, phrase: String, name: String) -> Result<(), String> {
    let relay = clean_relay(&relay)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if load_engine(&handle)?.is_some() {
            return Err("Sync is already on.".to_string());
        }
        let phrase = RecoveryPhrase::parse(&phrase).map_err(|error| error.to_string())?;
        let transport = Http { base: relay.clone() };
        let engine = engine::recover(&transport, &relay, &phrase, name.trim()).map_err(|error| error.to_string())?;
        begin(&handle, engine)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn sync_devices(app: AppHandle) -> Result<Vec<SyncDevice>, String> {
    with_engine(app, |engine, transport, _| {
        Ok(engine
            .devices(transport)
            .map_err(|error| error.to_string())?
            .into_iter()
            .map(|device| SyncDevice {
                id: device.id,
                name: device.name,
                added_at: device.added_at as f64,
                last_seen_at: device.last_seen_at.map(|at| at as f64),
                removed: device.removed,
                this_device: device.this_device,
            })
            .collect())
    })
    .await
}

/// Remove a lost device: everyone else gets a new key.
#[tauri::command]
#[specta::specta]
pub async fn sync_remove_device(app: AppHandle, id: String) -> Result<(), String> {
    with_engine(app, move |engine, transport, app| {
        let store = read_store(app)?;
        let synced = engine.remove_device(transport, &id, &store).map_err(|error| error.to_string())?;
        written_after(app, engine, synced, store["revision"].as_i64())
    })
    .await
}

/// Stop syncing on this device. The data stays here as it is; the vault and
/// the other devices are untouched.
#[tauri::command]
#[specta::specta]
pub async fn sync_off(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let sync = handle.state::<Sync>();
        let mut inner = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let vault = match inner.engine.take() {
            Some(engine) => Some(engine::hex(&engine.vault)),
            None => std::fs::read_to_string(sync_dir(&handle)?.join("state.json"))
                .ok()
                .and_then(|text| serde_json::from_str::<Value>(&text).ok())
                .and_then(|state| state["vault"].as_str().map(str::to_string)),
        };
        inner.joining = None;
        if let Some(vault) = vault {
            keychain::remove(&keychain::vault_keys(&vault))?;
        }
        let dir = sync_dir(&handle)?;
        if dir.exists() {
            std::fs::remove_dir_all(&dir).map_err(|error| format!("Couldn't remove the sync folder: {error}"))?;
        }
        set_status(&sync, |status| *status = SyncStatus { state: "off".into(), ..Default::default() });
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Open an attachment another device added: fetch its file from the relay,
/// keep it here, and hand it back. None when it has no file on the relay
/// (sync off, or added before sync was on and not uploaded yet).
#[tauri::command]
#[specta::specta]
pub async fn sync_fetch_attachment(app: AppHandle, id: String) -> Result<Option<Vec<u8>>, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let store = read_store(&handle)?;
        let Some(name) = engine::attachment_blob(&store, &id) else { return Ok(None) };
        // Signed in with the engine held, then fetched with it let go.
        let (fetcher, relay) = {
            let sync = handle.state::<Sync>();
            let mut inner = sync.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            if inner.engine.is_none() {
                inner.engine = load_engine(&handle)?;
            }
            let Some(engine) = inner.engine.as_mut() else { return Ok(None) };
            let transport = Http { base: engine.relay.clone() };
            (engine.fetcher(&transport).map_err(|error| error.to_string())?, engine.relay.clone())
        };
        let bytes = fetcher.fetch(&Http { base: relay }, &name).map_err(|error| error.to_string())?;
        let state = handle.state::<DataStore>();
        crate::store_commands::write_file(&handle, &state, &id, &bytes)?;
        Ok(Some(bytes))
    })
    .await
    .map_err(|error| error.to_string())?
}
