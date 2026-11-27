//! Hermione's sync relay (docs/decisions/004-sync.md, section 5).
//!
//! The relay keeps a log of sealed envelopes per vault and hands them to the
//! vault's other devices. It can't open any of them. What it checks: the
//! envelope's signature is by a device in the vault's device list (so it can
//! refuse junk), the device uploading it is the one that signed it, and each
//! device's numbers for a document go up by one with no gaps or reuse.
//!
//! Devices sign in by signing a one-time challenge with their device key and
//! get a token for an hour. A revoked device's token stops working at once.

mod keys;

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::body::Bytes;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Path as UrlPath, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use ed25519_dalek::{Signature, VerifyingKey};
use hermione_sync::envelope::{self, DeviceId, Devices, VaultId};
use hermione_sync::keys::SignedBoxKey;
use rand_core::{OsRng, RngCore};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::broadcast;

/// What a device signs to create a vault: this, then the vault id and its own id.
pub const CREATE_CONTEXT: &[u8] = b"hermione-relay/v1/create";
/// What a device signs to sign in: this, the vault id, its id, then the challenge.
pub const SESSION_CONTEXT: &[u8] = b"hermione-relay/v1/session";
/// What the recovery phrase's access key signs: this, the lookup, the
/// challenge, then the id of the device joining with it.
pub const RECOVERY_CONTEXT: &[u8] = b"hermione-relay/v1/recovery";
/// A pairing mailbox stays open this long: the invite's five minutes and a margin.
pub(crate) const MAILBOX_LIFE: Duration =
    Duration::from_secs(hermione_sync::pairing::INVITE_LIFE + 60);
pub(crate) const MAX_MAILBOXES: usize = 10_000;
/// Hellos and welcomes are small; key boxes hold a few keys.
pub(crate) const MAX_SMALL: usize = 16 << 10;

pub(crate) const CHALLENGE_LIFE: Duration = Duration::from_secs(60);
const SESSION_LIFE: Duration = Duration::from_secs(3600);
/// Envelopes per upload and per download page.
pub const MAX_BATCH: usize = 1000;

#[derive(Clone, Debug)]
pub struct Config {
    /// When set, creating a vault needs `Authorization: Bearer <this>`. A
    /// self-hosted relay can leave it unset and stay private by other means.
    pub create_token: Option<String>,
    /// Stored envelope bytes a vault may hold.
    pub quota_bytes: u64,
    /// The largest request body.
    pub max_request: usize,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            create_token: None,
            quota_bytes: 1 << 30,
            max_request: 16 << 20,
        }
    }
}

struct Pending {
    vault: VaultId,
    device: DeviceId,
    until: Instant,
}

/// Where a new device and a paired one swap their sealed hello and welcome.
/// A recovery challenge: which phrase lookup it's for, and until when.
pub(crate) type RecoveryChallenge = ([u8; 16], Instant);

pub(crate) struct Mailbox {
    pub(crate) vault: VaultId,
    pub(crate) until: Instant,
    pub(crate) hello: Option<Vec<u8>>,
    welcome: Option<Vec<u8>>,
}

#[derive(Clone)]
pub(crate) struct Session {
    vault: VaultId,
    pub(crate) device: DeviceId,
    until: Instant,
}

pub struct Relay {
    db: Mutex<Connection>,
    config: Config,
    challenges: Mutex<HashMap<[u8; 32], Pending>>,
    sessions: Mutex<HashMap<String, Session>>,
    /// "Something new" pings per vault, carrying the vault's latest cursor.
    watchers: Mutex<HashMap<VaultId, broadcast::Sender<u64>>>,
    pub(crate) mailboxes: Mutex<HashMap<[u8; 16], Mailbox>>,
    /// One-time challenges for a recovery phrase, by challenge: its lookup.
    pub(crate) recovery_challenges: Mutex<HashMap<[u8; 32], RecoveryChallenge>>,
}

const SCHEMA: &str = "
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS vaults (
  id BLOB PRIMARY KEY,
  created_at INTEGER NOT NULL,
  cursor INTEGER NOT NULL DEFAULT 0,
  epoch INTEGER NOT NULL DEFAULT 1,
  bytes INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS devices (
  vault BLOB NOT NULL,
  id BLOB NOT NULL,
  added_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_epoch INTEGER,
  last_seen INTEGER,
  box_key BLOB,
  box_signature BLOB,
  PRIMARY KEY (vault, id)
);
CREATE TABLE IF NOT EXISTS key_boxes (
  vault BLOB NOT NULL,
  device BLOB NOT NULL,
  body BLOB NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (vault, device)
);
CREATE TABLE IF NOT EXISTS recovery (
  lookup BLOB PRIMARY KEY,
  vault BLOB NOT NULL UNIQUE,
  access BLOB NOT NULL,
  body BLOB NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS envelopes (
  vault BLOB NOT NULL,
  seq INTEGER NOT NULL,
  doc TEXT NOT NULL,
  device BLOB NOT NULL,
  device_seq INTEGER NOT NULL,
  body BLOB NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (vault, seq)
);
CREATE UNIQUE INDEX IF NOT EXISTS envelopes_by_device ON envelopes (vault, doc, device, device_seq);
CREATE INDEX IF NOT EXISTS envelopes_by_doc ON envelopes (vault, doc, seq);
-- The last number each device used per document, kept apart from the
-- envelopes so it survives when a snapshot lets them go (E11).
CREATE TABLE IF NOT EXISTS device_seqs (
  vault BLOB NOT NULL,
  doc TEXT NOT NULL,
  device BLOB NOT NULL,
  last INTEGER NOT NULL,
  PRIMARY KEY (vault, doc, device)
);
-- One snapshot per document: a sealed whole copy holding every envelope up
-- to the relay cursor `through`.
CREATE TABLE IF NOT EXISTS snapshots (
  vault BLOB NOT NULL,
  doc TEXT NOT NULL,
  through INTEGER NOT NULL,
  device BLOB NOT NULL,
  body BLOB NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (vault, doc)
);
-- E10: sealed attachment parts, kept until a device of the vault deletes
-- them (one no issue uses any more) or the vault is deleted.
CREATE TABLE IF NOT EXISTS blobs (
  vault BLOB NOT NULL,
  name TEXT NOT NULL,
  part INTEGER NOT NULL,
  parts INTEGER NOT NULL,
  device BLOB NOT NULL,
  body BLOB NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (vault, name, part)
);
INSERT OR IGNORE INTO device_seqs (vault, doc, device, last)
  SELECT vault, doc, device, MAX(device_seq) FROM envelopes GROUP BY vault, doc, device;
";

impl Relay {
    /// A relay on the SQLite file at `path`, or in memory when `None` (tests).
    pub fn open(path: Option<&Path>, config: Config) -> rusqlite::Result<Arc<Relay>> {
        let db = match path {
            Some(path) => Connection::open(path)?,
            None => Connection::open_in_memory()?,
        };
        db.execute_batch(SCHEMA)?;
        Ok(Arc::new(Relay {
            db: Mutex::new(db),
            config,
            challenges: Mutex::new(HashMap::new()),
            sessions: Mutex::new(HashMap::new()),
            watchers: Mutex::new(HashMap::new()),
            mailboxes: Mutex::new(HashMap::new()),
            recovery_challenges: Mutex::new(HashMap::new()),
        }))
    }

    pub(crate) fn db(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.db
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn watcher(&self, vault: &VaultId) -> broadcast::Sender<u64> {
        let mut watchers = self
            .watchers
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        watchers
            .entry(*vault)
            .or_insert_with(|| broadcast::channel(16).0)
            .clone()
    }

    pub(crate) fn active_devices(&self, vault: &VaultId) -> Result<Devices, Fail> {
        let db = self.db();
        let mut query = db
            .prepare("SELECT id FROM devices WHERE vault = ?1 AND revoked_at IS NULL")
            .map_err(Fail::db)?;
        let mut devices = Devices::default();
        for id in query
            .query_map([&vault[..]], |row| row.get::<_, Vec<u8>>(0))
            .map_err(Fail::db)?
        {
            if let Ok(id) = id.map_err(Fail::db)?.try_into() {
                devices.add(id);
            }
        }
        Ok(devices)
    }

    /// The session behind a token, if it's for this vault, unexpired, and its device still paired.
    pub(crate) fn session(&self, token: Option<&str>, vault: &VaultId) -> Result<Session, Fail> {
        let refused = || Fail::new(StatusCode::UNAUTHORIZED, "Sign in again.");
        let token = token.ok_or_else(refused)?;
        let session = {
            let mut sessions = self
                .sessions
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            sessions.retain(|_, session| session.until > Instant::now());
            sessions.get(token).cloned().ok_or_else(refused)?
        };
        if session.vault != *vault {
            return Err(Fail::new(
                StatusCode::FORBIDDEN,
                "That token is for another vault.",
            ));
        }
        if !self.active_devices(vault)?.contains(&session.device) {
            return Err(Fail::new(
                StatusCode::FORBIDDEN,
                "This device was removed from the vault.",
            ));
        }
        Ok(session)
    }

    fn end_sessions(&self, vault: &VaultId, device: Option<&DeviceId>) {
        let mut sessions = self
            .sessions
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        sessions.retain(|_, session| {
            session.vault != *vault || device.is_some_and(|device| session.device != *device)
        });
    }
}

/// An error as the API sends it: a status and `{"error": "..."}`, sometimes with more.
#[derive(Debug)]
pub struct Fail(StatusCode, Value);

impl Fail {
    pub(crate) fn new(status: StatusCode, message: &str) -> Fail {
        Fail(status, json!({ "error": message }))
    }

    pub(crate) fn db(error: rusqlite::Error) -> Fail {
        eprintln!("relay: storage error: {error}");
        Fail::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "The relay couldn't reach its storage.",
        )
    }
}

impl IntoResponse for Fail {
    fn into_response(self) -> Response {
        (self.0, Json(self.1)).into_response()
    }
}

pub(crate) fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs() as i64)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub(crate) fn unhex<const N: usize>(text: &str, what: &str) -> Result<[u8; N], Fail> {
    let bad = || {
        Fail::new(
            StatusCode::BAD_REQUEST,
            &format!("The {what} should be {} hex characters.", N * 2),
        )
    };
    if text.len() != N * 2 || !text.is_ascii() {
        return Err(bad());
    }
    let mut out = [0; N];
    for (index, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[index * 2..index * 2 + 2], 16).map_err(|_| bad())?;
    }
    Ok(out)
}

pub(crate) fn signed_by(device: &DeviceId, message: &[&[u8]], signature: &str) -> Result<(), Fail> {
    let refused = || {
        Fail::new(
            StatusCode::UNAUTHORIZED,
            "The signature doesn't match the device.",
        )
    };
    let key = VerifyingKey::from_bytes(device).map_err(|_| refused())?;
    let signature = Signature::from_bytes(&unhex::<64>(signature, "signature")?);
    key.verify_strict(&message.concat(), &signature)
        .map_err(|_| refused())
}

pub(crate) fn bearer(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
}

pub(crate) type Shared = State<Arc<Relay>>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateVault {
    vault: String,
    device: String,
    signature: String,
    #[serde(default)]
    box_key: Option<String>,
    #[serde(default)]
    box_signature: Option<String>,
    /// The key epoch the vault starts at (1 if left out).
    #[serde(default)]
    epoch: Option<u32>,
}

/// A device's box key and its signature, checked, if the request carried them.
pub(crate) fn box_key(
    device: &DeviceId,
    key: &Option<String>,
    signature: &Option<String>,
) -> Result<Option<SignedBoxKey>, Fail> {
    match (key, signature) {
        (None, None) => Ok(None),
        (Some(key), Some(signature)) => {
            let signed = SignedBoxKey {
                device: *device,
                box_key: unhex(key, "box key")?,
                signature: unhex(signature, "box key signature")?,
            };
            signed.verify().map_err(|_| {
                Fail::new(
                    StatusCode::BAD_REQUEST,
                    "The box key isn't signed by its device.",
                )
            })?;
            Ok(Some(signed))
        }
        _ => Err(Fail::new(
            StatusCode::BAD_REQUEST,
            "Send the box key and its signature together.",
        )),
    }
}

/// Add a device to a vault, or fill in its box key. A removed device can't come back.
pub(crate) fn insert_device(
    db: &Connection,
    vault: &VaultId,
    device: &DeviceId,
    boxed: Option<&SignedBoxKey>,
) -> Result<StatusCode, Fail> {
    VerifyingKey::from_bytes(device)
        .map_err(|_| Fail::new(StatusCode::BAD_REQUEST, "That isn't a device key."))?;
    let revoked: Option<Option<i64>> = db
        .query_row(
            "SELECT revoked_at FROM devices WHERE vault = ?1 AND id = ?2",
            params![&vault[..], &device[..]],
            |row| row.get(0),
        )
        .optional()
        .map_err(Fail::db)?;
    let (key, signature) = boxed.map_or((None, None), |boxed| {
        (Some(boxed.box_key.to_vec()), Some(boxed.signature.to_vec()))
    });
    match revoked {
        Some(Some(_)) => Err(Fail::new(
            StatusCode::CONFLICT,
            "That device was removed; pair it again with a new device key.",
        )),
        Some(None) => {
            if key.is_some() {
                db.execute(
                    "UPDATE devices SET box_key = ?3, box_signature = ?4 WHERE vault = ?1 AND id = ?2",
                    params![&vault[..], &device[..], key, signature],
                )
                .map_err(Fail::db)?;
            }
            Ok(StatusCode::OK)
        }
        None => {
            db.execute(
                "INSERT INTO devices (vault, id, added_at, box_key, box_signature) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![&vault[..], &device[..], now(), key, signature],
            )
            .map_err(Fail::db)?;
            Ok(StatusCode::CREATED)
        }
    }
}

async fn create_vault(
    State(relay): Shared,
    headers: HeaderMap,
    Json(body): Json<CreateVault>,
) -> Result<impl IntoResponse, Fail> {
    if let Some(token) = &relay.config.create_token {
        if bearer(&headers) != Some(token.as_str()) {
            return Err(Fail::new(
                StatusCode::UNAUTHORIZED,
                "Creating a vault on this relay needs its access token.",
            ));
        }
    }
    let vault: VaultId = unhex(&body.vault, "vault id")?;
    let device: DeviceId = unhex(&body.device, "device id")?;
    signed_by(&device, &[CREATE_CONTEXT, &vault, &device], &body.signature)?;
    let boxed = box_key(&device, &body.box_key, &body.box_signature)?;
    let mut db = relay.db();
    let tx = db.transaction().map_err(Fail::db)?;
    let made = tx
        .execute(
            "INSERT OR IGNORE INTO vaults (id, created_at, epoch) VALUES (?1, ?2, ?3)",
            params![&vault[..], now(), body.epoch.unwrap_or(1)],
        )
        .map_err(Fail::db)?;
    if made == 0 {
        return Err(Fail::new(
            StatusCode::CONFLICT,
            "That vault already exists.",
        ));
    }
    insert_device(&tx, &vault, &device, boxed.as_ref())?;
    tx.commit().map_err(Fail::db)?;
    Ok((StatusCode::CREATED, Json(json!({ "vault": body.vault }))))
}

#[derive(Deserialize)]
struct AskChallenge {
    device: String,
}

async fn challenge(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    Json(body): Json<AskChallenge>,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    let device: DeviceId = unhex(&body.device, "device id")?;
    if !relay.active_devices(&vault)?.contains(&device) {
        // The same answer for no vault and no device, so ids can't be probed.
        return Err(Fail::new(
            StatusCode::NOT_FOUND,
            "No such vault, or this device isn't in it.",
        ));
    }
    let mut challenge = [0; 32];
    OsRng.fill_bytes(&mut challenge);
    let mut challenges = relay
        .challenges
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    challenges.retain(|_, pending| pending.until > Instant::now());
    challenges.insert(
        challenge,
        Pending {
            vault,
            device,
            until: Instant::now() + CHALLENGE_LIFE,
        },
    );
    Ok(Json(
        json!({ "challenge": hex(&challenge), "expiresIn": CHALLENGE_LIFE.as_secs() }),
    ))
}

#[derive(Deserialize)]
struct SignIn {
    device: String,
    challenge: String,
    signature: String,
}

async fn sign_in(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    Json(body): Json<SignIn>,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    let device: DeviceId = unhex(&body.device, "device id")?;
    let challenge: [u8; 32] = unhex(&body.challenge, "challenge")?;
    // A challenge works once, whatever happens next.
    let pending = relay
        .challenges
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&challenge);
    match pending {
        Some(pending)
            if pending.vault == vault
                && pending.device == device
                && pending.until > Instant::now() => {}
        _ => {
            return Err(Fail::new(
                StatusCode::UNAUTHORIZED,
                "That challenge expired or was already used. Ask for a new one.",
            ))
        }
    }
    signed_by(
        &device,
        &[SESSION_CONTEXT, &vault, &device, &challenge],
        &body.signature,
    )?;
    if !relay.active_devices(&vault)?.contains(&device) {
        return Err(Fail::new(
            StatusCode::FORBIDDEN,
            "This device was removed from the vault.",
        ));
    }
    let mut token = [0; 32];
    OsRng.fill_bytes(&mut token);
    let token = hex(&token);
    relay
        .sessions
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(
            token.clone(),
            Session {
                vault,
                device,
                until: Instant::now() + SESSION_LIFE,
            },
        );
    relay
        .db()
        .execute(
            "UPDATE devices SET last_seen = ?3 WHERE vault = ?1 AND id = ?2",
            params![&vault[..], &device[..], now()],
        )
        .map_err(Fail::db)?;
    Ok(Json(
        json!({ "token": token, "expiresIn": SESSION_LIFE.as_secs() }),
    ))
}

/// Envelopes in a request or response body: each as a 4-byte big-endian length, then its bytes.
pub fn split_frames(mut body: &[u8]) -> Option<Vec<&[u8]>> {
    let mut out = Vec::new();
    while !body.is_empty() {
        let length = u32::from_be_bytes(body.get(..4)?.try_into().ok()?) as usize;
        out.push(body.get(4..4usize.checked_add(length)?)?);
        body = &body[4 + length..];
    }
    Some(out)
}

pub fn join_frames<'a>(envelopes: impl IntoIterator<Item = &'a [u8]>) -> Vec<u8> {
    let mut out = Vec::new();
    for bytes in envelopes {
        out.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
        out.extend_from_slice(bytes);
    }
    out
}

async fn append(
    State(relay): Shared,
    UrlPath((vault, doc)): UrlPath<(String, String)>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    let session = relay.session(bearer(&headers), &vault)?;
    let frames = split_frames(&body)
        .ok_or_else(|| Fail::new(StatusCode::BAD_REQUEST, "The upload is cut short."))?;
    if frames.len() > MAX_BATCH {
        return Err(Fail::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Send at most 1000 envelopes at a time.",
        ));
    }
    let devices = relay.active_devices(&vault)?;
    let mut checked = Vec::with_capacity(frames.len());
    for bytes in frames {
        let header = envelope::verify(bytes, &vault, &devices)
            .map_err(|error| Fail::new(StatusCode::BAD_REQUEST, &error.to_string()))?;
        if header.doc != doc {
            return Err(Fail::new(
                StatusCode::BAD_REQUEST,
                "An envelope is for a different document than this address.",
            ));
        }
        if header.device != session.device {
            return Err(Fail::new(
                StatusCode::FORBIDDEN,
                "A device can only upload envelopes it signed.",
            ));
        }
        checked.push((header.seq, bytes));
    }

    let mut db = relay.db();
    let tx = db.transaction().map_err(Fail::db)?;
    let (mut cursor, mut bytes_used): (i64, i64) = tx
        .query_row(
            "SELECT cursor, bytes FROM vaults WHERE id = ?1",
            [&vault[..]],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(Fail::db)?;
    let mut last: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(last), 0) FROM device_seqs WHERE vault = ?1 AND doc = ?2 AND device = ?3",
            params![&vault[..], &doc, &session.device[..]],
            |row| row.get(0),
        )
        .map_err(Fail::db)?;
    let mut stored = Vec::new();
    for (seq, bytes) in checked {
        let seq = seq as i64;
        if seq <= last {
            // Sending one again (after a lost reply) is fine; the same number with other contents isn't.
            let same: Option<(i64, Vec<u8>)> = tx
                .query_row(
                    "SELECT seq, body FROM envelopes WHERE vault = ?1 AND doc = ?2 AND device = ?3 AND device_seq = ?4",
                    params![&vault[..], &doc, &session.device[..], seq],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(Fail::db)?;
            match same {
                Some((at, body)) if body == bytes => {
                    stored.push(at);
                    continue;
                }
                // Let go after a snapshot: it's held there, so nothing to do.
                None if compacted(&tx, &vault, &doc)? => continue,
                _ => {
                    return Err(Fail(
                        StatusCode::CONFLICT,
                        json!({ "error": "That number was already used for another change. Carry on from the next one.", "next": last + 1 }),
                    ))
                }
            }
        }
        if seq != last + 1 {
            return Err(Fail(
                StatusCode::CONFLICT,
                json!({ "error": "Envelopes must be sent in order, with no gaps.", "next": last + 1 }),
            ));
        }
        if bytes_used as u64 + bytes.len() as u64 > relay.config.quota_bytes {
            return Err(Fail::new(
                StatusCode::INSUFFICIENT_STORAGE,
                "This vault is full.",
            ));
        }
        cursor += 1;
        bytes_used += bytes.len() as i64;
        last = seq;
        tx.execute(
            "INSERT INTO envelopes (vault, seq, doc, device, device_seq, body, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![&vault[..], cursor, &doc, &session.device[..], seq, bytes, now()],
        )
        .map_err(Fail::db)?;
        stored.push(cursor);
    }
    tx.execute(
        "INSERT INTO device_seqs (vault, doc, device, last) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (vault, doc, device) DO UPDATE SET last = MAX(last, excluded.last)",
        params![&vault[..], &doc, &session.device[..], last],
    )
    .map_err(Fail::db)?;
    tx.execute(
        "UPDATE vaults SET cursor = ?2, bytes = ?3 WHERE id = ?1",
        params![&vault[..], cursor, bytes_used],
    )
    .map_err(Fail::db)?;
    tx.commit().map_err(Fail::db)?;
    drop(db);
    let _ = relay.watcher(&vault).send(cursor as u64);
    Ok(Json(json!({ "stored": stored, "cursor": cursor })))
}

#[derive(Deserialize)]
struct After {
    after: Option<i64>,
    limit: Option<usize>,
}

/// Envelopes for a document after a cursor. The body is frames, each the
/// relay's 8-byte cursor for it, then the envelope as a frame.
async fn read(
    State(relay): Shared,
    UrlPath((vault, doc)): UrlPath<(String, String)>,
    Query(after): Query<After>,
    headers: HeaderMap,
) -> Result<Response, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let limit = after.limit.unwrap_or(MAX_BATCH).clamp(1, MAX_BATCH);
    let db = relay.db();
    let mut query = db.prepare("SELECT seq, body FROM envelopes WHERE vault = ?1 AND doc = ?2 AND seq > ?3 ORDER BY seq LIMIT ?4").map_err(Fail::db)?;
    let rows = query
        .query_map(
            params![&vault[..], &doc, after.after.unwrap_or(0), limit as i64 + 1],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, Vec<u8>>(1)?)),
        )
        .map_err(Fail::db)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(Fail::db)?;
    let more = rows.len() > limit;
    let mut body = Vec::new();
    for (seq, envelope) in rows.iter().take(limit) {
        body.extend_from_slice(&(*seq as u64).to_be_bytes());
        body.extend_from_slice(&(envelope.len() as u32).to_be_bytes());
        body.extend_from_slice(envelope);
    }
    let mut response = body.into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    if more {
        response
            .headers_mut()
            .insert("x-hermione-more", HeaderValue::from_static("true"));
    }
    Ok(response)
}

/// Which documents have something after a cursor, so a device asks only about those.
async fn changes(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    Query(after): Query<After>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let db = relay.db();
    let cursor: i64 = db
        .query_row(
            "SELECT cursor FROM vaults WHERE id = ?1",
            [&vault[..]],
            |row| row.get(0),
        )
        .map_err(Fail::db)?;
    // A document shows if it has envelopes after the cursor, or a snapshot
    // that took the place of some after it (fetch that first). A device
    // starting from nothing (after 0) is shown every snapshot, the first
    // device's import among them.
    let mut query = db
        .prepare(
            "SELECT doc, MAX(last), MAX(snapshot) FROM (
               SELECT doc, MAX(seq) AS last, NULL AS snapshot FROM envelopes WHERE vault = ?1 AND seq > ?2 GROUP BY doc
               UNION ALL
               SELECT doc, through AS last, through AS snapshot FROM snapshots WHERE vault = ?1 AND (through > ?2 OR ?2 = 0)
             ) GROUP BY doc ORDER BY doc",
        )
        .map_err(Fail::db)?;
    let docs = query
        .query_map(params![&vault[..], after.after.unwrap_or(0)], |row| {
            Ok(json!({
                "doc": row.get::<_, String>(0)?,
                "last": row.get::<_, i64>(1)?,
                "snapshot": row.get::<_, Option<i64>>(2)?,
            }))
        })
        .map_err(Fail::db)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(Fail::db)?;
    Ok(Json(json!({ "cursor": cursor, "docs": docs })))
}

async fn list_devices(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let db = relay.db();
    let mut query = db.prepare("SELECT id, added_at, revoked_at, last_seen, box_key, box_signature, revoked_epoch FROM devices WHERE vault = ?1 ORDER BY added_at, id").map_err(Fail::db)?;
    let devices = query
        .query_map([&vault[..]], |row| {
            Ok(json!({
                "device": hex(&row.get::<_, Vec<u8>>(0)?),
                "addedAt": row.get::<_, i64>(1)?,
                "revokedAt": row.get::<_, Option<i64>>(2)?,
                "lastSeenAt": row.get::<_, Option<i64>>(3)?,
                "boxKey": row.get::<_, Option<Vec<u8>>>(4)?.map(|key| hex(&key)),
                "boxSignature": row.get::<_, Option<Vec<u8>>>(5)?.map(|signature| hex(&signature)),
                "revokedEpoch": row.get::<_, Option<i64>>(6)?,
            }))
        })
        .map_err(Fail::db)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(Fail::db)?;
    let epoch: i64 = db
        .query_row(
            "SELECT epoch FROM vaults WHERE id = ?1",
            [&vault[..]],
            |row| row.get(0),
        )
        .map_err(Fail::db)?;
    Ok(Json(json!({ "devices": devices, "epoch": epoch })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddDevice {
    device: String,
    #[serde(default)]
    box_key: Option<String>,
    #[serde(default)]
    box_signature: Option<String>,
}

/// A paired device adds a new one (after pairing, E5). A revoked device can't come back.
async fn add_device(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    headers: HeaderMap,
    Json(body): Json<AddDevice>,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let device: DeviceId = unhex(&body.device, "device id")?;
    let boxed = box_key(&device, &body.box_key, &body.box_signature)?;
    insert_device(&relay.db(), &vault, &device, boxed.as_ref())
}

#[derive(Deserialize)]
struct RevokeQuery {
    /// The key epoch the revoke starts: the vault's current epoch plus one.
    epoch: i64,
}

/// Remove a device and start a new key epoch. One revoke per epoch: if two
/// devices remove at once, the second is told the epoch moved and tries again
/// with the new key, so there are never two keys for one epoch.
async fn revoke_device(
    State(relay): Shared,
    UrlPath((vault, device)): UrlPath<(String, String)>,
    Query(query): Query<RevokeQuery>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let device: DeviceId = unhex(&device, "device id")?;
    {
        let mut db = relay.db();
        let tx = db.transaction().map_err(Fail::db)?;
        let epoch: i64 = tx
            .query_row(
                "SELECT epoch FROM vaults WHERE id = ?1",
                [&vault[..]],
                |row| row.get(0),
            )
            .map_err(Fail::db)?;
        if query.epoch != epoch + 1 {
            return Err(Fail(
                StatusCode::CONFLICT,
                json!({ "error": "The vault's keys changed meanwhile. Fetch the new key and try again.", "epoch": epoch }),
            ));
        }
        let changed = tx
            .execute(
                "UPDATE devices SET revoked_at = ?3, revoked_epoch = ?4 WHERE vault = ?1 AND id = ?2 AND revoked_at IS NULL",
                params![&vault[..], &device[..], now(), query.epoch],
            )
            .map_err(Fail::db)?;
        if changed == 0 {
            return Err(Fail::new(
                StatusCode::NOT_FOUND,
                "That device isn't in this vault.",
            ));
        }
        tx.execute(
            "UPDATE vaults SET epoch = ?2 WHERE id = ?1",
            params![&vault[..], query.epoch],
        )
        .map_err(Fail::db)?;
        tx.commit().map_err(Fail::db)?;
    }
    relay.end_sessions(&vault, Some(&device));
    Ok(StatusCode::NO_CONTENT)
}

/// Whether a snapshot of `doc` has let some of its envelopes go.
fn compacted(db: &Connection, vault: &VaultId, doc: &str) -> Result<bool, Fail> {
    db.query_row(
        "SELECT 1 FROM snapshots WHERE vault = ?1 AND doc = ?2",
        params![&vault[..], doc],
        |_| Ok(()),
    )
    .optional()
    .map(|found| found.is_some())
    .map_err(Fail::db)
}

#[derive(Deserialize)]
struct Through {
    through: i64,
}

/// E11: store a sealed snapshot of a document holding everything up to the
/// relay cursor `through`, and let go of the envelopes it holds. The device
/// read and merged all of them first; a newer snapshot replaces an older one.
async fn put_snapshot(
    State(relay): Shared,
    UrlPath((vault, doc)): UrlPath<(String, String)>,
    Query(through): Query<Through>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    let session = relay.session(bearer(&headers), &vault)?;
    let devices = relay.active_devices(&vault)?;
    let header = envelope::verify(&body, &vault, &devices)
        .map_err(|error| Fail::new(StatusCode::BAD_REQUEST, &error.to_string()))?;
    if header.doc != format!("{}{doc}", hermione_sync::exchange::SNAPSHOT_PREFIX) {
        return Err(Fail::new(
            StatusCode::BAD_REQUEST,
            "That isn't a snapshot of this document.",
        ));
    }
    if header.device != session.device {
        return Err(Fail::new(
            StatusCode::FORBIDDEN,
            "A device can only upload snapshots it signed.",
        ));
    }

    let mut db = relay.db();
    let tx = db.transaction().map_err(Fail::db)?;
    let (cursor, bytes_used): (i64, i64) = tx
        .query_row(
            "SELECT cursor, bytes FROM vaults WHERE id = ?1",
            [&vault[..]],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(Fail::db)?;
    if through.through < 0 || through.through > cursor {
        return Err(Fail::new(
            StatusCode::BAD_REQUEST,
            "A snapshot can't hold envelopes the relay hasn't got yet.",
        ));
    }
    let older: Option<(i64, i64)> = tx
        .query_row(
            "SELECT through, length(body) FROM snapshots WHERE vault = ?1 AND doc = ?2",
            params![&vault[..], &doc],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(Fail::db)?;
    if let Some((held, _)) = older {
        if held >= through.through {
            return Err(Fail(
                StatusCode::CONFLICT,
                json!({ "error": "The relay already has a snapshot this recent.", "through": held }),
            ));
        }
    }
    let freed: i64 = tx
        .query_row(
            "SELECT COALESCE(SUM(length(body)), 0) FROM envelopes WHERE vault = ?1 AND doc = ?2 AND seq <= ?3",
            params![&vault[..], &doc, through.through],
            |row| row.get(0),
        )
        .map_err(Fail::db)?;
    let after = bytes_used - freed - older.map_or(0, |(_, len)| len) + body.len() as i64;
    if after as u64 > relay.config.quota_bytes && after > bytes_used {
        return Err(Fail::new(
            StatusCode::INSUFFICIENT_STORAGE,
            "This vault is full.",
        ));
    }
    let dropped = tx
        .execute(
            "DELETE FROM envelopes WHERE vault = ?1 AND doc = ?2 AND seq <= ?3",
            params![&vault[..], &doc, through.through],
        )
        .map_err(Fail::db)?;
    tx.execute(
        "INSERT OR REPLACE INTO snapshots (vault, doc, through, device, body, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![&vault[..], &doc, through.through, &session.device[..], &body[..], now()],
    )
    .map_err(Fail::db)?;
    tx.execute(
        "UPDATE vaults SET bytes = ?2 WHERE id = ?1",
        params![&vault[..], after.max(0)],
    )
    .map_err(Fail::db)?;
    tx.commit().map_err(Fail::db)?;
    Ok(Json(
        json!({ "through": through.through, "dropped": dropped }),
    ))
}

/// The latest snapshot of a document, with `x-hermione-through`: read the
/// envelopes after that cursor next.
async fn get_snapshot(
    State(relay): Shared,
    UrlPath((vault, doc)): UrlPath<(String, String)>,
    headers: HeaderMap,
) -> Result<Response, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let found: Option<(i64, Vec<u8>)> = relay
        .db()
        .query_row(
            "SELECT through, body FROM snapshots WHERE vault = ?1 AND doc = ?2",
            params![&vault[..], &doc],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(Fail::db)?;
    let (through, body) =
        found.ok_or_else(|| Fail::new(StatusCode::NOT_FOUND, "No snapshot of that document."))?;
    let mut response = body.into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    headers.insert(
        "x-hermione-through",
        HeaderValue::from_str(&through.to_string()).expect("digits"),
    );
    Ok(response)
}

/// E10: store one sealed part of an attachment. Parts never change: sending
/// the same one again is fine, a different one under the same name isn't.
async fn put_blob(
    State(relay): Shared,
    UrlPath((vault, name, part)): UrlPath<(String, String, u64)>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    let session = relay.session(bearer(&headers), &vault)?;
    let devices = relay.active_devices(&vault)?;
    let header = envelope::verify(&body, &vault, &devices)
        .map_err(|error| Fail::new(StatusCode::BAD_REQUEST, &error.to_string()))?;
    let (named, parts) = hermione_sync::blobs::parse_part_doc(&header.doc)
        .ok_or_else(|| Fail::new(StatusCode::BAD_REQUEST, "That isn't part of an attachment."))?;
    if named != name || header.seq != part || part == 0 || part > parts {
        return Err(Fail::new(
            StatusCode::BAD_REQUEST,
            "That part is for another attachment or place.",
        ));
    }
    if header.device != session.device {
        return Err(Fail::new(
            StatusCode::FORBIDDEN,
            "A device can only upload parts it signed.",
        ));
    }
    let mut db = relay.db();
    let tx = db.transaction().map_err(Fail::db)?;
    let held: Option<(i64, Vec<u8>)> = tx
        .query_row(
            "SELECT parts, body FROM blobs WHERE vault = ?1 AND name = ?2 AND part = ?3",
            params![&vault[..], &name, part as i64],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(Fail::db)?;
    if let Some((held_parts, _)) = held {
        // Another device may seal the same file: same name, its own envelope. Keep the first.
        if held_parts as u64 != parts {
            return Err(Fail::new(
                StatusCode::CONFLICT,
                "That attachment is already stored with another number of parts.",
            ));
        }
        return Ok((StatusCode::OK, Json(json!({ "stored": false }))));
    }
    let bytes_used: i64 = tx
        .query_row(
            "SELECT bytes FROM vaults WHERE id = ?1",
            [&vault[..]],
            |row| row.get(0),
        )
        .map_err(Fail::db)?;
    if bytes_used as u64 + body.len() as u64 > relay.config.quota_bytes {
        return Err(Fail::new(
            StatusCode::INSUFFICIENT_STORAGE,
            "This vault is full.",
        ));
    }
    tx.execute(
        "INSERT INTO blobs (vault, name, part, parts, device, body, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![&vault[..], &name, part as i64, parts as i64, &session.device[..], &body[..], now()],
    )
    .map_err(Fail::db)?;
    tx.execute(
        "UPDATE vaults SET bytes = bytes + ?2 WHERE id = ?1",
        params![&vault[..], body.len() as i64],
    )
    .map_err(Fail::db)?;
    tx.commit().map_err(Fail::db)?;
    Ok((StatusCode::CREATED, Json(json!({ "stored": true }))))
}

/// One sealed part of an attachment, with `x-hermione-parts`: how many there are.
async fn get_blob(
    State(relay): Shared,
    UrlPath((vault, name, part)): UrlPath<(String, String, u64)>,
    headers: HeaderMap,
) -> Result<Response, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let found: Option<(i64, Vec<u8>)> = relay
        .db()
        .query_row(
            "SELECT parts, body FROM blobs WHERE vault = ?1 AND name = ?2 AND part = ?3",
            params![&vault[..], &name, part as i64],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(Fail::db)?;
    let (parts, body) =
        found.ok_or_else(|| Fail::new(StatusCode::NOT_FOUND, "No such part of an attachment."))?;
    let mut response = body.into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    headers.insert(
        "x-hermione-parts",
        HeaderValue::from_str(&parts.to_string()).expect("digits"),
    );
    Ok(response)
}

/// Every attachment stored for the vault: its name, parts, size and when its
/// last part came. Devices use it to find the ones nothing refers to any more.
async fn list_blobs(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let db = relay.db();
    let mut query = db
        .prepare(
            "SELECT name, MAX(parts), SUM(LENGTH(body)), MAX(at) FROM blobs WHERE vault = ?1 GROUP BY name ORDER BY name",
        )
        .map_err(Fail::db)?;
    let blobs = query
        .query_map([&vault[..]], |row| {
            Ok(json!({
                "name": row.get::<_, String>(0)?,
                "parts": row.get::<_, i64>(1)?,
                "bytes": row.get::<_, i64>(2)?,
                "at": row.get::<_, i64>(3)?,
            }))
        })
        .map_err(Fail::db)?
        .collect::<rusqlite::Result<Vec<Value>>>()
        .map_err(Fail::db)?;
    Ok(Json(json!({ "blobs": blobs })))
}

/// Delete every part of one attachment, freeing its space. Any current device
/// of the vault may: the relay can't see which attachments are in use, so the
/// devices decide (after a grace period, see the engine's sweep).
async fn delete_blob(
    State(relay): Shared,
    UrlPath((vault, name)): UrlPath<(String, String)>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let mut db = relay.db();
    let tx = db.transaction().map_err(Fail::db)?;
    let freed: i64 = tx
        .query_row(
            "SELECT COALESCE(SUM(LENGTH(body)), 0) FROM blobs WHERE vault = ?1 AND name = ?2",
            params![&vault[..], &name],
            |row| row.get(0),
        )
        .map_err(Fail::db)?;
    let deleted = tx
        .execute(
            "DELETE FROM blobs WHERE vault = ?1 AND name = ?2",
            params![&vault[..], &name],
        )
        .map_err(Fail::db)?;
    tx.execute(
        "UPDATE vaults SET bytes = MAX(bytes - ?2, 0) WHERE id = ?1",
        params![&vault[..], freed],
    )
    .map_err(Fail::db)?;
    tx.commit().map_err(Fail::db)?;
    Ok(Json(json!({ "deleted": deleted > 0, "freed": freed })))
}

/// Delete the vault and everything stored for it. Local copies are untouched.
async fn delete_vault(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    {
        let mut db = relay.db();
        let tx = db.transaction().map_err(Fail::db)?;
        for table in [
            "envelopes WHERE vault",
            "device_seqs WHERE vault",
            "snapshots WHERE vault",
            "blobs WHERE vault",
            "devices WHERE vault",
            "key_boxes WHERE vault",
            "recovery WHERE vault",
            "vaults WHERE id",
        ] {
            tx.execute(&format!("DELETE FROM {table} = ?1"), [&vault[..]])
                .map_err(Fail::db)?;
        }
        tx.commit().map_err(Fail::db)?;
    }
    relay.end_sessions(&vault, None);
    relay
        .watchers
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&vault);
    relay
        .mailboxes
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .retain(|_, mailbox| mailbox.vault != vault);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct WatchQuery {
    token: String,
}

/// Pings `{"cursor": n}` whenever the vault gets something new, and once on connecting.
async fn watch(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    Query(query): Query<WatchQuery>,
    upgrade: WebSocketUpgrade,
) -> Result<Response, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(Some(&query.token), &vault)?;
    let cursor: i64 = relay
        .db()
        .query_row(
            "SELECT cursor FROM vaults WHERE id = ?1",
            [&vault[..]],
            |row| row.get(0),
        )
        .map_err(Fail::db)?;
    let pings = relay.watcher(&vault).subscribe();
    Ok(upgrade.on_upgrade(move |socket| {
        watching(relay, vault, query.token, socket, pings, cursor as u64)
    }))
}

async fn watching(
    relay: Arc<Relay>,
    vault: VaultId,
    token: String,
    mut socket: WebSocket,
    mut pings: broadcast::Receiver<u64>,
    cursor: u64,
) {
    let ping = |cursor: u64| Message::Text(json!({ "cursor": cursor }).to_string().into());
    if socket.send(ping(cursor)).await.is_err() {
        return;
    }
    loop {
        tokio::select! {
            news = pings.recv() => match news {
                Ok(cursor) => {
                    // A revoked device or an expired token hears nothing more.
                    if relay.session(Some(&token), &vault).is_err() || socket.send(ping(cursor)).await.is_err() {
                        return;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => return,
            },
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => return,
                Some(Ok(_)) => continue,
            },
        }
    }
}

pub fn router(relay: Arc<Relay>) -> Router {
    use keys::{
        get_key_box, get_mailbox, open_mailbox, put_key_box, put_mailbox, put_recovery,
        recovery_challenge, recovery_open,
    };
    let limit = relay.config.max_request;
    Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/v1/vaults", post(create_vault))
        .route("/v1/vaults/{vault}", delete(delete_vault))
        .route("/v1/vaults/{vault}/challenge", post(challenge))
        .route("/v1/vaults/{vault}/session", post(sign_in))
        .route("/v1/vaults/{vault}/changes", get(changes))
        .route(
            "/v1/vaults/{vault}/devices",
            get(list_devices).post(add_device),
        )
        .route("/v1/vaults/{vault}/devices/{device}", delete(revoke_device))
        .route(
            "/v1/vaults/{vault}/devices/{device}/keys",
            get(get_key_box).put(put_key_box),
        )
        .route("/v1/vaults/{vault}/recovery", put(put_recovery))
        .route("/v1/vaults/{vault}/pairing", post(open_mailbox))
        .route("/v1/recovery/{lookup}/challenge", post(recovery_challenge))
        .route("/v1/recovery/{lookup}/open", post(recovery_open))
        .route(
            "/v1/pairing/{mailbox}/{slot}",
            get(get_mailbox).put(put_mailbox),
        )
        .route("/v1/vaults/{vault}/watch", get(watch))
        .route("/v1/vaults/{vault}/docs/{*doc}", get(read).post(append))
        .route("/v1/vaults/{vault}/blobs", get(list_blobs))
        .route("/v1/vaults/{vault}/blobs/{name}", delete(delete_blob))
        .route(
            "/v1/vaults/{vault}/blobs/{name}/{part}",
            get(get_blob).put(put_blob),
        )
        .route(
            "/v1/vaults/{vault}/snapshots/{*doc}",
            get(get_snapshot).put(put_snapshot),
        )
        .layer(DefaultBodyLimit::max(limit))
        .with_state(relay)
}
