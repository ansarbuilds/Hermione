//! E13: everything a device does to sync through a relay, in one place.
//!
//! The engine holds this device's copy of the documents, what it has sent and
//! seen, and its keys, and talks to the relay through a [`Transport`] the app
//! provides (HTTP in the desktop app, the relay's router in tests). It never
//! touches files: [`Engine::sync`] takes the store as the app last saved it
//! and hands back the store to write when other devices changed something.
//!
//! What the app keeps between runs: [`Engine::state`] and [`Engine::documents`]
//! in its data folder, and [`Engine::secrets`] in the system keychain.

use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

use crate::envelope::{self, DeviceId, DeviceKey, Devices, Keyring, Sequences, VaultId, VaultKey};
use crate::exchange::{self, Outbox, Rotation};
use crate::keys::{BoxKey, KeyBox, RecoveryPhrase, SignedBoxKey};
use crate::nearby::{self, Beacon, EnvelopeLog, Exchanged, Local};
use crate::pairing::Invite;
use crate::{PageConflict, Replica};

/// What a device signs to create a vault (the relay's `CREATE_CONTEXT`).
pub const CREATE_CONTEXT: &[u8] = b"hermione-relay/v1/create";
/// What a device signs to sign in (the relay's `SESSION_CONTEXT`).
pub const SESSION_CONTEXT: &[u8] = b"hermione-relay/v1/session";
/// What the phrase's access key signs to recover (the relay's `RECOVERY_CONTEXT`).
pub const RECOVERY_CONTEXT: &[u8] = b"hermione-relay/v1/recovery";
/// After this many envelopes for one document, the device leaves a snapshot
/// so the relay can let them go (E11).
pub const COMPACT_AFTER: u64 = 500;
const PAGE: usize = 1000;
/// An attachment nothing refers to stays on the relay this long before a
/// device deletes it: time for a device that's been away to bring in an edit
/// that still uses it, and longer than the app's 14 daily backups.
pub const ATTACHMENT_GRACE: u64 = 30 * 24 * 60 * 60;
/// How often a device looks for attachments to delete.
const SWEEP_EVERY: u64 = 24 * 60 * 60;

/// Where the app keeps attachment files, by attachment id: read to upload.
pub trait Files {
    fn read(&self, id: &str) -> Option<Vec<u8>>;
}

/// For syncing without attachments (tests, and the Wi-Fi exchange).
pub struct NoFiles;

impl Files for NoFiles {
    fn read(&self, _: &str) -> Option<Vec<u8>> {
        None
    }
}

/// Every attachment record in a store, wherever it sits.
fn attachments(value: &Value, out: &mut Vec<serde_json::Map<String, Value>>) {
    match value {
        Value::Object(map) => {
            for (key, child) in map {
                if key == "attachments" {
                    for item in child.as_array().into_iter().flatten() {
                        if let Some(record) = item.as_object() {
                            out.push(record.clone());
                        }
                    }
                } else {
                    attachments(child, out);
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|item| attachments(item, out)),
        _ => {}
    }
}

/// Give each attachment `blob` its name, by attachment id.
fn name_attachments(value: &mut Value, names: &BTreeMap<String, String>) {
    match value {
        Value::Object(map) => {
            for (key, child) in map.iter_mut() {
                if key == "attachments" {
                    for item in child.as_array_mut().into_iter().flatten() {
                        let id = item["id"].as_str().unwrap_or_default().to_string();
                        if let Some(name) = names.get(&id) {
                            item["blob"] = json!(name);
                        }
                    }
                } else {
                    name_attachments(child, names);
                }
            }
        }
        Value::Array(items) => items
            .iter_mut()
            .for_each(|item| name_attachments(item, names)),
        _ => {}
    }
}

/// A reply from the relay.
pub struct Reply {
    pub status: u16,
    pub body: Vec<u8>,
    /// Header names in lower case.
    pub headers: Vec<(String, String)>,
}

impl Reply {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or(Value::Null)
    }

    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }
}

/// How the engine reaches the relay. `path` starts with `/v1/`; the transport
/// adds the relay's address. JSON bodies start with `{`; others are bytes.
pub trait Transport {
    fn call(
        &self,
        method: &str,
        path: &str,
        token: Option<&str>,
        body: Vec<u8>,
    ) -> std::result::Result<Reply, String>;
}

#[derive(Debug)]
pub enum EngineError {
    /// The relay couldn't be reached: keep the changes and try later.
    Offline(String),
    /// The relay said no.
    Relay {
        status: u16,
        message: String,
    },
    /// This device was removed from the vault.
    Removed,
    Sync(crate::Error),
    Other(String),
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            EngineError::Offline(why) => write!(f, "Can't reach the sync server: {why}"),
            EngineError::Relay { message, .. } => f.write_str(message),
            EngineError::Removed => f.write_str("This device was removed from sync."),
            EngineError::Sync(error) => write!(f, "{error}"),
            EngineError::Other(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for EngineError {}

impl From<crate::Error> for EngineError {
    fn from(error: crate::Error) -> Self {
        EngineError::Sync(error)
    }
}

impl From<envelope::EnvelopeError> for EngineError {
    fn from(error: envelope::EnvelopeError) -> Self {
        EngineError::Sync(error.into())
    }
}

pub type Result<T> = std::result::Result<T, EngineError>;

fn other(error: impl std::fmt::Display) -> EngineError {
    EngineError::Other(error.to_string())
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn unhex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(text.get(at..at + 2)?, 16).ok())
        .collect()
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs())
}

/// The keys that go in the keychain, as one blob.
pub struct Secrets {
    pub device: DeviceKey,
    pub box_key: BoxKey,
    pub keys: Keyring,
}

impl Secrets {
    pub fn to_bytes(&self) -> zeroize::Zeroizing<Vec<u8>> {
        let mut out = zeroize::Zeroizing::new(Vec::new());
        out.extend_from_slice(b"HMSK\x01");
        out.extend_from_slice(self.device.secret().as_ref());
        out.extend_from_slice(self.box_key.secret().as_ref());
        for key in self.keys.all() {
            out.extend_from_slice(&key.epoch().to_be_bytes());
            out.extend_from_slice(key.secret());
        }
        out
    }

    pub fn from_bytes(bytes: &[u8]) -> Option<Secrets> {
        if bytes.len() < 5 + 64 + 36
            || &bytes[..5] != b"HMSK\x01"
            || !(bytes.len() - 69).is_multiple_of(36)
        {
            return None;
        }
        let device = DeviceKey::from_bytes(bytes[5..37].try_into().ok()?);
        let box_key = BoxKey::from_bytes(bytes[37..69].try_into().ok()?);
        let mut keys: Option<Keyring> = None;
        for chunk in bytes[69..].chunks(36) {
            let key = VaultKey::from_bytes(
                u32::from_be_bytes(chunk[..4].try_into().ok()?),
                chunk[4..].try_into().ok()?,
            );
            match keys.as_mut() {
                Some(ring) => ring.add(key),
                None => keys = Some(Keyring::new(key)),
            }
        }
        Some(Secrets {
            device,
            box_key,
            keys: keys?,
        })
    }
}

/// One of the vault's devices, as the settings screen lists it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub added_at: i64,
    pub last_seen_at: Option<i64>,
    pub removed: bool,
    pub this_device: bool,
}

/// What one sync did.
#[derive(Debug, Default)]
pub struct Synced {
    /// The store to write, when other devices changed something.
    pub store: Option<Value>,
    pub sent: usize,
    pub received: usize,
    /// Pages written on two devices at once; both sides are in their history.
    pub conflicts: usize,
    /// Attachments sealed and uploaded.
    pub uploaded: usize,
    /// An attachment that couldn't be uploaded (too large, the vault full),
    /// while the rest of the sync went on. Tried again next time.
    pub attachment_error: Option<String>,
    /// Attachments deleted from the relay because nothing used them.
    pub swept: usize,
}

/// A device's sync: its documents, its place in the relay's log, its keys.
pub struct Engine {
    pub vault: VaultId,
    /// The relay's address, as the person typed it.
    pub relay: String,
    /// This device's name, shown on the others.
    pub name: String,
    /// How many envelopes of one document before this device leaves a snapshot.
    pub compact_after: u64,
    /// How long an unused attachment stays on the relay ([`ATTACHMENT_GRACE`]).
    pub attachment_grace: u64,
    /// When this device last looked for unused attachments.
    last_sweep: Option<u64>,
    secrets: Secrets,
    replica: Replica,
    outbox: Outbox,
    seen: Sequences,
    /// Where this device is in the relay's changes feed.
    cursor: i64,
    /// Envelopes read per document since its last snapshot.
    since_snapshot: BTreeMap<String, u64>,
    log: EnvelopeLog,
    /// For each document, the last of this device's envelopes the relay took.
    /// Envelopes sealed while the relay was out of reach (a Wi-Fi sync, say)
    /// wait in the log until then.
    uploaded: BTreeMap<String, u64>,
    token: Option<(String, u64)>,
    pub last_synced: Option<u64>,
    /// A pairing this device is showing, and the hello once it comes.
    inviting: Option<(Invite, Option<crate::pairing::Hello>)>,
    /// A device that just joined holds nothing yet: it takes the vault's
    /// documents before sending anything, and its own file is replaced.
    fresh: bool,
    /// A device that joined with the phrase adds itself to the vault's
    /// device list once it has the vault document.
    pending_device: Option<SignedBoxKey>,
    /// The file as of the last sync, and the one before: what this device's
    /// own edits are measured against (see [`Engine::sync`]).
    base: Option<Value>,
    prev_base: Option<Value>,
    /// The revision and fingerprint of the file sync last wrote.
    written: Option<(i64, [u8; 32])>,
}

/// Who this device is on the local network (see [`Engine::nearby_id`]).
#[derive(Clone)]
pub struct NearbyId {
    pub vault: VaultId,
    keys: Keyring,
    pub me: DeviceId,
}

impl NearbyId {
    /// The beacon saying this device takes connections on `port`.
    pub fn beacon(&self, port: u16) -> Option<Beacon> {
        Beacon::for_device(&self.vault, &self.keys, &self.me, port)
    }

    /// Whether a beacon is from another device of this vault.
    pub fn knows(&self, beacon: &Beacon) -> bool {
        beacon.is_ours(&self.vault, &self.keys, &self.me)
    }
}

/// A Wi-Fi exchange ready to run, away from the engine (see [`Engine::nearby_offer`]).
pub struct NearbyOffer {
    vault: VaultId,
    device: DeviceKey,
    devices: Devices,
    log: EnvelopeLog,
}

impl NearbyOffer {
    fn local(&self) -> Local<'_> {
        Local {
            vault: &self.vault,
            device: &self.device,
            devices: &self.devices,
        }
    }

    /// Connect to a nearby device of the vault and swap envelopes.
    pub fn connect(&self, address: std::net::SocketAddr) -> nearby::Result<Exchanged> {
        nearby::sync_with(address, &self.local(), &self.log)
    }

    /// Answer a nearby device that connected.
    pub fn answer(&self, stream: std::net::TcpStream) -> nearby::Result<Exchanged> {
        nearby::answer(stream, &self.local(), &self.log)
    }
}

/// Fetches attachments without holding the engine (see [`Engine::fetcher`]).
pub struct Fetcher {
    vault: VaultId,
    token: String,
    signers: Devices,
    keys: Keyring,
}

impl Fetcher {
    pub fn fetch(&self, transport: &dyn Transport, name: &str) -> Result<Vec<u8>> {
        let get = |part: u64| -> Result<Reply> {
            let reply = send(
                transport,
                "GET",
                &format!("/v1/vaults/{}/blobs/{name}/{part}", hex(&self.vault)),
                Some(&self.token),
                Vec::new(),
            )?;
            if reply.status == 404 {
                return Err(other("That file isn't on the sync server any more."));
            }
            check(reply, &[200])
        };
        let first = get(1)?;
        let total: u64 = first
            .header("x-hermione-parts")
            .and_then(|parts| parts.parse().ok())
            .filter(|parts| (1..=crate::blobs::MAX_PARTS).contains(parts))
            .ok_or_else(|| other("The sync server sent a damaged file."))?;
        let mut parts = vec![first.body];
        for part in 2..=total {
            parts.push(get(part)?.body);
        }
        crate::blobs::open_blob(name, &parts, &self.vault, &self.signers, &self.keys).map_err(other)
    }
}

/// The `blob` name of the attachment with this id, anywhere in a store.
pub fn attachment_blob(store: &Value, id: &str) -> Option<String> {
    let mut records = Vec::new();
    attachments(store, &mut records);
    records
        .into_iter()
        .find(|record| record.get("id").and_then(Value::as_str) == Some(id))?
        .get("blob")?
        .as_str()
        .map(str::to_string)
}

/// A new device waiting to be let in.
pub struct Joining {
    invite: Invite,
    device: DeviceKey,
    box_key: BoxKey,
    name: String,
    /// The six digits to compare with the other device.
    pub code: String,
}

fn check(reply: Reply, ok: &[u16]) -> Result<Reply> {
    if ok.contains(&reply.status) {
        return Ok(reply);
    }
    let message = reply.json()["error"]
        .as_str()
        .map(str::to_string)
        .unwrap_or_else(|| format!("The sync server answered {}.", reply.status));
    if reply.status == 403 && message.contains("removed") {
        return Err(EngineError::Removed);
    }
    Err(EngineError::Relay {
        status: reply.status,
        message,
    })
}

fn send(
    transport: &dyn Transport,
    method: &str,
    path: &str,
    token: Option<&str>,
    body: Vec<u8>,
) -> Result<Reply> {
    transport
        .call(method, path, token, body)
        .map_err(EngineError::Offline)
}

fn json_body(value: Value) -> Vec<u8> {
    value.to_string().into_bytes()
}

impl Engine {
    fn blank(
        vault: VaultId,
        relay: &str,
        name: &str,
        secrets: Secrets,
        replica: Replica,
    ) -> Engine {
        Engine {
            vault,
            relay: relay.trim_end_matches('/').to_string(),
            name: name.to_string(),
            compact_after: COMPACT_AFTER,
            attachment_grace: ATTACHMENT_GRACE,
            last_sweep: None,
            secrets,
            replica,
            outbox: Outbox::default(),
            seen: Sequences::default(),
            cursor: 0,
            since_snapshot: BTreeMap::new(),
            log: EnvelopeLog::default(),
            uploaded: BTreeMap::new(),
            token: None,
            last_synced: None,
            inviting: None,
            fresh: false,
            pending_device: None,
            base: None,
            prev_base: None,
            written: None,
        }
    }

    pub fn device_id(&self) -> DeviceId {
        self.secrets.device.id()
    }

    pub fn secrets(&self) -> &Secrets {
        &self.secrets
    }

    /// Turn sync on for this device's data: a new vault on the relay, with
    /// this device as its first. Returns the recovery phrase to show once.
    pub fn create(
        transport: &dyn Transport,
        relay: &str,
        name: &str,
        store: &Value,
        create_token: Option<&str>,
    ) -> Result<(Engine, RecoveryPhrase)> {
        let device = DeviceKey::generate();
        let box_key = BoxKey::generate();
        let signed = SignedBoxKey::new(&device, &box_key);
        let vault = envelope::new_vault_id();
        let keys = Keyring::new(VaultKey::generate(1));
        let phrase = RecoveryPhrase::generate();
        let lock = phrase.lock();

        let mut replica = Replica::import(&device.id(), store)?;
        replica.add_device(&signed, name, now() as i64)?;
        replica.set_recovery(&lock)?;

        let body = json!({
            "vault": hex(&vault),
            "device": hex(&device.id()),
            "signature": hex(&device.sign(&[CREATE_CONTEXT, &vault, &device.id()].concat())),
            "boxKey": hex(&signed.box_key),
            "boxSignature": hex(&signed.signature),
        });
        check(
            send(
                transport,
                "POST",
                "/v1/vaults",
                create_token,
                json_body(body),
            )?,
            &[201],
        )?;

        let secrets = Secrets {
            device,
            box_key,
            keys,
        };
        let mut engine = Engine::blank(vault, relay, name, secrets, replica);
        let token = engine.token(transport)?;
        let sealed = KeyBox::for_phrase(&engine.secrets.keys, &lock).map_err(other)?;
        check(
            send(
                transport,
                "PUT",
                &format!("/v1/vaults/{}/recovery", hex(&vault)),
                Some(&token),
                json_body(
                    json!({ "lookup": hex(&lock.lookup), "access": hex(&lock.access), "box": hex(&sealed) }),
                ),
            )?,
            &[200, 201, 204],
        )?;
        // The import travels as one snapshot per document; only later changes go as envelopes.
        for doc in engine.replica.doc_names() {
            engine.put_snapshot(transport, &token, &doc, 0)?;
        }
        engine.outbox = Outbox::from_snapshot(&mut engine.replica);
        engine.base = Some(store.clone());
        engine.last_synced = Some(now());
        Ok((engine, phrase))
    }

    fn put_snapshot(
        &mut self,
        transport: &dyn Transport,
        token: &str,
        doc: &str,
        through: i64,
    ) -> Result<()> {
        let sealed = exchange::seal_snapshot(
            &mut self.replica,
            doc,
            &self.vault,
            &self.secrets.device,
            &self.secrets.keys,
        )?;
        check(
            send(
                transport,
                "PUT",
                &format!(
                    "/v1/vaults/{}/snapshots/{doc}?through={through}",
                    hex(&self.vault)
                ),
                Some(token),
                sealed,
            )?,
            // 409: someone left one as recent; nothing lost.
            &[200, 409],
        )?;
        self.since_snapshot.remove(doc);
        self.trim_log(doc);
        Ok(())
    }

    /// A snapshot holds `doc` now: its envelopes needn't be kept for nearby
    /// devices, apart from this device's own the relay hasn't taken yet.
    fn trim_log(&mut self, doc: &str) {
        let own = self.uploaded.get(doc).copied().unwrap_or(0);
        let me = self.device_id();
        self.log.trim_doc(doc, &me, own);
    }

    /// A signed-in token, signing in again when the last is near its hour.
    fn token(&mut self, transport: &dyn Transport) -> Result<String> {
        if let Some((token, until)) = &self.token {
            if *until > now() + 60 {
                return Ok(token.clone());
            }
        }
        let me = self.secrets.device.id();
        let asked = send(
            transport,
            "POST",
            &format!("/v1/vaults/{}/challenge", hex(&self.vault)),
            None,
            json_body(json!({ "device": hex(&me) })),
        )?;
        if asked.status == 404 {
            return Err(EngineError::Removed);
        }
        let asked = check(asked, &[200])?.json();
        let challenge = asked["challenge"]
            .as_str()
            .and_then(unhex)
            .ok_or_else(|| other("The sync server sent no challenge."))?;
        let signature = self
            .secrets
            .device
            .sign(&[SESSION_CONTEXT, &self.vault[..], &me, &challenge].concat());
        let signed = check(
            send(
                transport,
                "POST",
                &format!("/v1/vaults/{}/session", hex(&self.vault)),
                None,
                json_body(json!({ "device": hex(&me), "challenge": hex(&challenge), "signature": hex(&signature) })),
            )?,
            &[200],
        )?
        .json();
        let token = signed["token"]
            .as_str()
            .ok_or_else(|| other("The sync server sent no token."))?
            .to_string();
        let life = signed["expiresIn"].as_u64().unwrap_or(3600);
        self.token = Some((token.clone(), now() + life));
        Ok(token)
    }

    /// The relay's device list, and the vault's key epoch there.
    fn relay_devices(&mut self, transport: &dyn Transport, token: &str) -> Result<(Value, u32)> {
        let list = check(
            send(
                transport,
                "GET",
                &format!("/v1/vaults/{}/devices", hex(&self.vault)),
                Some(token),
                Vec::new(),
            )?,
            &[200],
        )?
        .json();
        let epoch = list["epoch"].as_u64().unwrap_or(1) as u32;
        Ok((list["devices"].clone(), epoch))
    }

    /// Who may have signed what: the relay's list and the vault document's.
    fn signers(&self, relay_list: &Value) -> Devices {
        let mut devices = self.replica.trusted();
        for entry in relay_list.as_array().into_iter().flatten() {
            let Some(id) = entry["device"]
                .as_str()
                .and_then(unhex)
                .and_then(|bytes| DeviceId::try_from(bytes).ok())
            else {
                continue;
            };
            match entry["revokedEpoch"].as_u64() {
                Some(epoch) => devices.revoke_from(id, epoch as u32),
                None => devices.add(id),
            }
        }
        devices
    }

    /// Send what changed here, take what changed elsewhere. `store` is the
    /// file as the app last saved it.
    pub fn sync(&mut self, transport: &dyn Transport, store: &Value) -> Result<Synced> {
        self.sync_files(transport, store, &NoFiles)
    }

    /// [`Engine::sync`], also uploading attachments added here (E10): each
    /// file is sealed and stored on the relay, and its record gets the
    /// `blob` name other devices fetch it by. Once a day, attachments nothing
    /// uses any more are deleted from the relay.
    pub fn sync_files(
        &mut self,
        transport: &dyn Transport,
        store: &Value,
        files: &dyn Files,
    ) -> Result<Synced> {
        match self.sync_once(transport, store, files) {
            // The token ended early (the relay restarted, say): sign in again, once.
            Err(EngineError::Relay { status: 401, .. }) => {
                self.token = None;
                self.sync_once(transport, store, files)
            }
            other => other,
        }
    }

    fn sync_once(
        &mut self,
        transport: &dyn Transport,
        store: &Value,
        files: &dyn Files,
    ) -> Result<Synced> {
        let mut out = Synced::default();
        let token = self.token(transport)?;
        let (relay_list, epoch) = self.relay_devices(transport, &token)?;

        // A device was removed elsewhere: this one's new key waits in its key box.
        if self.secrets.keys.current().map_or(0, VaultKey::epoch) < epoch {
            let boxed = check(
                send(
                    transport,
                    "GET",
                    &format!(
                        "/v1/vaults/{}/devices/{}/keys",
                        hex(&self.vault),
                        hex(&self.device_id())
                    ),
                    Some(&token),
                    Vec::new(),
                )?,
                &[200],
            )?;
            let ring =
                KeyBox::open_for_device(&boxed.body, &self.secrets.device, &self.secrets.box_key)
                    .map_err(other)?;
            for key in ring.all() {
                self.secrets.keys.add(key.clone());
            }
        }

        // Attachments added here first, so the relay has each file before
        // any device learns its name. Then send what this device sealed
        // since the relay last took something, now or while it was out of reach.
        let edits = if self.fresh {
            None
        } else {
            let mut edits = self.local_edits(store);
            self.upload_attachments(transport, &token, &mut edits, files, &mut out)?;
            Some(edits)
        };
        self.seal_edits(edits)?;
        let unsent = self
            .log
            .from_sender_after(&self.device_id(), &self.uploaded);
        for (doc, envelopes) in unsent {
            for batch in envelopes.chunks(PAGE) {
                let mut body = Vec::new();
                for (_, bytes) in batch {
                    body.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
                    body.extend_from_slice(bytes);
                }
                check(
                    send(
                        transport,
                        "POST",
                        &format!("/v1/vaults/{}/docs/{doc}", hex(&self.vault)),
                        Some(&token),
                        body,
                    )?,
                    &[200],
                )?;
                out.sent += batch.len();
                if let Some((seq, _)) = batch.last() {
                    self.uploaded.insert(doc.clone(), *seq);
                }
            }
        }

        // Receive.
        let signers = self.signers(&relay_list);
        let feed = check(
            send(
                transport,
                "GET",
                &format!(
                    "/v1/vaults/{}/changes?after={}",
                    hex(&self.vault),
                    self.cursor
                ),
                Some(&token),
                Vec::new(),
            )?,
            &[200],
        )?
        .json();
        let mut conflicts: Vec<PageConflict> = Vec::new();
        for entry in feed["docs"].as_array().into_iter().flatten() {
            let Some(doc) = entry["doc"].as_str() else {
                continue;
            };
            let mut after = self.cursor;
            if let Some(through) = entry["snapshot"].as_i64() {
                if through > self.cursor || self.cursor == 0 {
                    let got = check(
                        send(
                            transport,
                            "GET",
                            &format!("/v1/vaults/{}/snapshots/{doc}", hex(&self.vault)),
                            Some(&token),
                            Vec::new(),
                        )?,
                        &[200],
                    )?;
                    exchange::open_snapshot(
                        &mut self.replica,
                        &got.body,
                        &self.vault,
                        &signers,
                        &self.secrets.keys,
                    )?;
                    after = after.max(through);
                    out.received += 1;
                    self.trim_log(doc);
                }
            }
            loop {
                let page = check(
                    send(
                        transport,
                        "GET",
                        &format!(
                            "/v1/vaults/{}/docs/{doc}?after={after}&limit={PAGE}",
                            hex(&self.vault)
                        ),
                        Some(&token),
                        Vec::new(),
                    )?,
                    &[200],
                )?;
                let more = page.header("x-hermione-more") == Some("true");
                let mut rest = &page.body[..];
                while rest.len() >= 12 {
                    let at = u64::from_be_bytes(rest[..8].try_into().expect("8 bytes")) as i64;
                    let len = u32::from_be_bytes(rest[8..12].try_into().expect("4 bytes")) as usize;
                    let Some(bytes) = rest.get(12..12 + len) else {
                        break;
                    };
                    out.received += self.take_envelope(bytes, &signers, &mut conflicts);
                    *self.since_snapshot.entry(doc.to_string()).or_default() += 1;
                    after = after.max(at);
                    rest = &rest[12 + len..];
                }
                if !more {
                    break;
                }
            }
        }
        self.cursor = self.cursor.max(feed["cursor"].as_i64().unwrap_or(0));
        self.fresh = false;
        if !self.replica.devices().is_empty() {
            if let Some(key) = self.pending_device.take() {
                self.replica.add_device(&key, &self.name, now() as i64)?;
            }
        }

        // Snapshot documents with a long tail, so the relay can let it go.
        let long: Vec<String> = self
            .since_snapshot
            .iter()
            .filter(|(_, count)| **count >= self.compact_after)
            .map(|(doc, _)| doc.clone())
            .collect();
        for doc in long {
            self.put_snapshot(transport, &token, &doc, self.cursor)?;
        }

        self.settle(store, &conflicts, &mut out)?;
        self.last_synced = Some(now());

        if self
            .last_sweep
            .is_none_or(|at| now().saturating_sub(at) >= SWEEP_EVERY)
        {
            match self.sweep_attachments(transport, store) {
                Ok(swept) => out.swept = swept,
                Err(EngineError::Offline(why)) => return Err(EngineError::Offline(why)),
                // A failed sweep costs nothing but space; try again tomorrow.
                Err(_) => self.last_sweep = Some(now()),
            }
        }
        Ok(out)
    }

    /// Seal and store each attachment that has a file here and no `blob`
    /// name yet, then name it in `edits`.
    fn upload_attachments(
        &mut self,
        transport: &dyn Transport,
        token: &str,
        edits: &mut Value,
        files: &dyn Files,
        out: &mut Synced,
    ) -> Result<()> {
        let mut records = Vec::new();
        attachments(&edits["workspaces"], &mut records);
        let mut names = BTreeMap::new();
        for record in records {
            if record.get("blob").and_then(Value::as_str).is_some() {
                continue;
            }
            let Some(id) = record.get("id").and_then(Value::as_str) else {
                continue;
            };
            let Some(bytes) = files.read(id) else {
                continue;
            };
            match self.put_attachment(transport, token, &bytes) {
                Ok(name) => {
                    names.insert(id.to_string(), name);
                    out.uploaded += 1;
                }
                Err(EngineError::Offline(why)) => return Err(EngineError::Offline(why)),
                Err(error) => {
                    let label = record
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("A file");
                    out.attachment_error = Some(format!("{label} didn't upload: {error}"));
                }
            }
        }
        if !names.is_empty() {
            name_attachments(&mut edits["workspaces"], &names);
        }
        Ok(())
    }

    /// Seal one file and store its parts. Returns its name.
    fn put_attachment(
        &self,
        transport: &dyn Transport,
        token: &str,
        bytes: &[u8],
    ) -> Result<String> {
        let (name, parts) =
            crate::blobs::seal_blob(&self.vault, &self.secrets.keys, &self.secrets.device, bytes)?;
        for (index, part) in parts.into_iter().enumerate() {
            check(
                send(
                    transport,
                    "PUT",
                    &format!("/v1/vaults/{}/blobs/{name}/{}", hex(&self.vault), index + 1),
                    Some(token),
                    part,
                )?,
                &[200, 201],
            )?;
        }
        Ok(name)
    }

    /// Fetch an attachment's file from the relay by its `blob` name, checked
    /// against the name, when it's opened on a device that doesn't have it.
    pub fn fetch_attachment(&mut self, transport: &dyn Transport, name: &str) -> Result<Vec<u8>> {
        self.fetcher(transport)?.fetch(transport, name)
    }

    /// What fetching needs, signed in, so a long download can run with the
    /// engine let go (see [`Fetcher`]).
    pub fn fetcher(&mut self, transport: &dyn Transport) -> Result<Fetcher> {
        let token = self.token(transport)?;
        let (relay_list, _) = self.relay_devices(transport, &token)?;
        Ok(Fetcher {
            vault: self.vault,
            token,
            signers: self.signers(&relay_list),
            keys: self.secrets.keys.clone(),
        })
    }

    /// Delete from the relay every attachment no record refers to (in the
    /// documents or in `store`, the file as the app last saved it) and that
    /// has been there longer than [`Engine::attachment_grace`]. Returns how
    /// many went.
    pub fn sweep_attachments(&mut self, transport: &dyn Transport, store: &Value) -> Result<usize> {
        let token = self.token(transport)?;
        let mut records = Vec::new();
        attachments(&self.replica.projection(store), &mut records);
        attachments(store, &mut records);
        let used: std::collections::BTreeSet<String> = records
            .iter()
            .filter_map(|record| record.get("blob")?.as_str().map(str::to_string))
            .collect();
        let listed = check(
            send(
                transport,
                "GET",
                &format!("/v1/vaults/{}/blobs", hex(&self.vault)),
                Some(&token),
                Vec::new(),
            )?,
            &[200],
        )?
        .json();
        let mut swept = 0;
        for blob in listed["blobs"].as_array().into_iter().flatten() {
            let Some(name) = blob["name"].as_str() else {
                continue;
            };
            let age = now().saturating_sub(blob["at"].as_u64().unwrap_or(u64::MAX));
            if used.contains(name) || age < self.attachment_grace {
                continue;
            }
            check(
                send(
                    transport,
                    "DELETE",
                    &format!("/v1/vaults/{}/blobs/{name}", hex(&self.vault)),
                    Some(&token),
                    Vec::new(),
                )?,
                &[200],
            )?;
            swept += 1;
        }
        self.last_sweep = Some(now());
        Ok(swept)
    }

    /// Commit this device's edits and seal them into the log, where the relay
    /// upload and nearby devices find them. A device that just joined has
    /// nothing of its own to send yet.
    fn seal_local(&mut self, store: &Value) -> Result<()> {
        let edits = (!self.fresh).then(|| self.local_edits(store));
        self.seal_edits(edits)
    }

    fn seal_edits(&mut self, edits: Option<Value>) -> Result<()> {
        if let Some(edits) = edits {
            self.replica.commit(&edits)?;
        }
        let sealed = self.outbox.seal(
            &mut self.replica,
            &self.vault,
            &self.secrets.device,
            &self.secrets.keys,
        )?;
        for bytes in sealed {
            self.log.add(bytes);
        }
        Ok(())
    }

    /// Open and merge one envelope from another device; keep it in the log to
    /// pass on if it merged. Returns how many merged (0 or 1).
    fn take_envelope(
        &mut self,
        bytes: &[u8],
        signers: &Devices,
        conflicts: &mut Vec<PageConflict>,
    ) -> usize {
        let got = exchange::receive(
            &mut self.replica,
            &[bytes.to_vec()],
            &self.vault,
            signers,
            &self.secrets.keys,
            &mut self.seen,
        );
        if got.refused.is_empty() {
            self.log.add(bytes.to_vec());
        }
        conflicts.extend(got.conflicts);
        got.merged
    }

    /// The file to write after taking other devices' changes, if it differs.
    fn settle(
        &mut self,
        store: &Value,
        conflicts: &[PageConflict],
        out: &mut Synced,
    ) -> Result<()> {
        // What other devices changed, as the file to write.
        let mut next = self.replica.projection(store);
        if !conflicts.is_empty() {
            let me = self.device_id();
            let author = store["profile"]["id"].as_str().unwrap_or("").to_string();
            let at = iso_now();
            out.conflicts =
                exchange::keep_conflicts(&mut next, conflicts, &me, &author, &at.0, &at.1);
            if out.conflicts > 0 {
                self.replica.commit(&next)?;
                next = self.replica.projection(store);
            }
        }
        if same_data(&next, store) {
            // The file already says it all.
            self.base = Some(store.clone());
        } else {
            next["revision"] = json!(store["revision"].as_i64().unwrap_or(0) + 1);
            out.store = Some(next);
        }
        Ok(())
    }

    /// Who this device is on the local network: enough to send beacons and
    /// recognise the vault's other devices.
    pub fn nearby_id(&self) -> NearbyId {
        NearbyId {
            vault: self.vault,
            keys: self.secrets.keys.clone(),
            me: self.device_id(),
        }
    }

    /// Get ready to sync with a device on the same Wi-Fi (E7): seal this
    /// device's edits, then copy out what the exchange needs, so the engine
    /// isn't held while the network is slow. Pass what comes back to
    /// [`Engine::nearby_take`] with the same `store`.
    pub fn nearby_offer(&mut self, store: &Value) -> Result<NearbyOffer> {
        self.seal_local(store)?;
        Ok(NearbyOffer {
            vault: self.vault,
            device: DeviceKey::from_bytes(&self.secrets.device.secret()),
            devices: self.replica.trusted(),
            log: self.log.clone(),
        })
    }

    /// Merge what a nearby device sent. Its envelopes also reach the relay
    /// from that device, so they aren't uploaded from here.
    pub fn nearby_take(&mut self, store: &Value, received: &[Vec<u8>]) -> Result<Synced> {
        let mut out = Synced::default();
        if received.is_empty() {
            return Ok(out);
        }
        let signers = self.replica.trusted();
        let mut conflicts = Vec::new();
        for bytes in received {
            out.received += self.take_envelope(bytes, &signers, &mut conflicts);
        }
        if out.received > 0 {
            self.settle(store, &conflicts, &mut out)?;
        }
        Ok(out)
    }

    /// The app wrote the store [`Engine::sync`] handed back: what later
    /// edits are measured against.
    pub fn written(&mut self, store: &Value) {
        self.prev_base = self.base.take();
        self.base = Some(store.clone());
        self.written = Some((store["revision"].as_i64().unwrap_or(0), fingerprint(store)));
    }

    /// About how many things changed here since the last sync, for "3
    /// changes waiting": issues and pages count one each, other edits one per
    /// workspace.
    pub fn waiting(&self, store: &Value) -> usize {
        let Some(base) = &self.base else { return 0 };
        let empty = serde_json::Map::new();
        let spaces = |value: &Value| value["workspaces"].as_object().cloned().unwrap_or_default();
        let (before, now) = (spaces(base), spaces(store));
        let mut count = 0;
        for slug in before
            .keys()
            .chain(now.keys())
            .collect::<std::collections::BTreeSet<_>>()
        {
            let (a, b) = (before.get(slug), now.get(slug));
            if a == b {
                continue;
            }
            let (a, b) = (
                a.and_then(Value::as_object).unwrap_or(&empty),
                b.and_then(Value::as_object).unwrap_or(&empty),
            );
            let mut other = false;
            for key in a
                .keys()
                .chain(b.keys())
                .collect::<std::collections::BTreeSet<_>>()
            {
                if a.get(key) == b.get(key) {
                    continue;
                }
                match key.as_str() {
                    "issues" | "pages" => {
                        let (x, y) = (
                            a.get(key).and_then(Value::as_object).unwrap_or(&empty),
                            b.get(key).and_then(Value::as_object).unwrap_or(&empty),
                        );
                        count += x
                            .keys()
                            .chain(y.keys())
                            .collect::<std::collections::BTreeSet<_>>()
                            .into_iter()
                            .filter(|id| x.get(*id) != y.get(*id))
                            .count();
                    }
                    _ => other = true,
                }
            }
            count += usize::from(other);
        }
        count + usize::from(base["order"] != store["order"])
    }

    /// This device's edits laid over what the documents hold now.
    ///
    /// The app saves by reading the file, changing it and writing it back. A
    /// save that read the file just before sync wrote it writes back the old
    /// contents with its edit, and would undo what sync brought in if it were
    /// taken as it is. So the edits are what changed since the file sync last
    /// saw (or, after such a save, the one before), merged three ways.
    fn local_edits(&self, store: &Value) -> Value {
        let overwritten = match (&self.written, &self.prev_base) {
            (Some((revision, print)), Some(_)) => {
                store["revision"].as_i64() == Some(*revision) && fingerprint(store) != *print
            }
            _ => false,
        };
        let base = if overwritten {
            self.prev_base.as_ref()
        } else {
            self.base.as_ref()
        };
        let Some(base) = base else {
            return store.clone();
        };
        let current = self.replica.projection(store);
        merge3(Some(base), Some(store), Some(&current)).unwrap_or_else(|| store.clone())
    }

    /// Everything that must survive a restart, apart from the keys.
    pub fn state(&self) -> Value {
        json!({
            "version": 1,
            "vault": hex(&self.vault),
            "relay": self.relay,
            "name": self.name,
            "outbox": self.outbox.to_json(),
            "uploaded": self.uploaded,
            "logFloors": self.log.floors_json(),
            "lastSweep": self.last_sweep,
            "seen": self.seen.to_json(),
            "cursor": self.cursor,
            "sinceSnapshot": self.since_snapshot,
            "lastSynced": self.last_synced,
            "fresh": self.fresh,
            "base": self.base,
            "prevBase": self.prev_base,
            "written": self.written.map(|(revision, print)| json!([revision, hex(&print)])),
            "pendingDevice": self.pending_device.as_ref().map(|key| json!([hex(&key.device), hex(&key.box_key), hex(&key.signature)])),
        })
    }

    /// How many envelopes this device keeps for nearby devices.
    pub fn log_len(&self) -> usize {
        self.log.len()
    }

    /// The documents, and the envelope log for nearby devices.
    pub fn documents(&mut self) -> (BTreeMap<String, Vec<u8>>, Vec<u8>) {
        (self.replica.save(), self.log.to_bytes())
    }

    pub fn load(
        state: &Value,
        documents: &BTreeMap<String, Vec<u8>>,
        log: &[u8],
        secrets: Secrets,
    ) -> Result<Engine> {
        let vault: VaultId = state["vault"]
            .as_str()
            .and_then(unhex)
            .and_then(|bytes| bytes.try_into().ok())
            .ok_or_else(|| other("The sync state has no vault."))?;
        let replica = Replica::load(&secrets.device.id(), documents)?;
        let mut engine = Engine::blank(
            vault,
            state["relay"].as_str().unwrap_or(""),
            state["name"].as_str().unwrap_or("This device"),
            secrets,
            replica,
        );
        engine.outbox = Outbox::from_json(&state["outbox"]);
        // Before Wi-Fi sync, everything sealed went to the relay at once.
        engine.uploaded = serde_json::from_value(state["uploaded"].clone())
            .unwrap_or_else(|_| engine.outbox.seqs().clone());
        engine.seen = Sequences::from_json(&state["seen"]);
        engine.cursor = state["cursor"].as_i64().unwrap_or(0);
        engine.since_snapshot =
            serde_json::from_value(state["sinceSnapshot"].clone()).unwrap_or_default();
        engine.last_synced = state["lastSynced"].as_u64();
        engine.log = EnvelopeLog::from_bytes(log);
        engine.log.load_floors(&state["logFloors"]);
        engine.last_sweep = state["lastSweep"].as_u64();
        engine.fresh = state["fresh"].as_bool().unwrap_or(false);
        engine.base = Some(state["base"].clone()).filter(|value| !value.is_null());
        engine.prev_base = Some(state["prevBase"].clone()).filter(|value| !value.is_null());
        engine.written = state["written"].as_array().and_then(|parts| {
            Some((
                parts.first()?.as_i64()?,
                unhex(parts.get(1)?.as_str()?)?.try_into().ok()?,
            ))
        });
        engine.pending_device = state["pendingDevice"].as_array().and_then(|parts| {
            Some(SignedBoxKey {
                device: unhex(parts.first()?.as_str()?)?.try_into().ok()?,
                box_key: unhex(parts.get(1)?.as_str()?)?.try_into().ok()?,
                signature: unhex(parts.get(2)?.as_str()?)?.try_into().ok()?,
            })
        });
        Ok(engine)
    }

    /// The vault's devices, from the vault document, with when each was last seen.
    pub fn devices(&mut self, transport: &dyn Transport) -> Result<Vec<DeviceInfo>> {
        let token = self.token(transport)?;
        let (relay_list, _) = self.relay_devices(transport, &token)?;
        let me = hex(&self.device_id());
        let seen: BTreeMap<String, Option<i64>> = relay_list
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|entry| {
                Some((
                    entry["device"].as_str()?.to_string(),
                    entry["lastSeenAt"].as_i64(),
                ))
            })
            .collect();
        Ok(self
            .replica
            .devices()
            .into_iter()
            .map(|entry| {
                let id = hex(&entry.key.device);
                DeviceInfo {
                    last_seen_at: seen.get(&id).copied().flatten(),
                    this_device: id == me,
                    removed: entry.revoked.is_some(),
                    name: entry.name,
                    added_at: entry.added_at,
                    id,
                }
            })
            .collect())
    }

    /// Remove a device (a lost laptop): a new key for everyone who stays, so
    /// it can't read anything written after. `store` is the current file.
    pub fn remove_device(
        &mut self,
        transport: &dyn Transport,
        device: &str,
        store: &Value,
    ) -> Result<Synced> {
        let id: DeviceId = unhex(device)
            .and_then(|bytes| bytes.try_into().ok())
            .ok_or_else(|| other("That isn't a device id."))?;
        if id == self.device_id() {
            return Err(other(
                "To stop syncing this device, turn sync off here instead.",
            ));
        }
        // Up to date first, so the new key is sealed for everyone current.
        self.sync(transport, store)?;
        let token = self.token(transport)?;
        let rotation = Rotation::prepare(&self.replica, &self.secrets.keys, &id, now() as i64)?;
        let epoch = rotation.epoch();
        check(
            send(
                transport,
                "DELETE",
                &format!(
                    "/v1/vaults/{}/devices/{}?epoch={epoch}",
                    hex(&self.vault),
                    device
                ),
                Some(&token),
                Vec::new(),
            )?,
            &[204],
        )?;
        for (to, sealed) in &rotation.boxes {
            check(
                send(
                    transport,
                    "PUT",
                    &format!("/v1/vaults/{}/devices/{}/keys", hex(&self.vault), hex(to)),
                    Some(&token),
                    sealed.clone(),
                )?,
                &[204],
            )?;
        }
        if let (Some(sealed), Some(lock)) = (&rotation.recovery, self.replica.recovery()) {
            check(
                send(
                    transport,
                    "PUT",
                    &format!("/v1/vaults/{}/recovery", hex(&self.vault)),
                    Some(&token),
                    json_body(
                        json!({ "lookup": hex(&lock.lookup), "access": hex(&lock.access), "box": hex(sealed) }),
                    ),
                )?,
                &[200, 201, 204],
            )?;
        }
        rotation.apply(&mut self.replica, &mut self.secrets.keys)?;
        let store = self.replica.projection(store);
        self.sync(transport, &store)
    }

    /// Show an invite on this device: the link for the QR code.
    pub fn invite(&mut self, transport: &dyn Transport) -> Result<(String, String, u64)> {
        let token = self.token(transport)?;
        let invite = Invite::new(&self.relay, self.vault, now());
        check(
            send(
                transport,
                "POST",
                &format!("/v1/vaults/{}/pairing", hex(&self.vault)),
                Some(&token),
                json_body(json!({ "mailbox": hex(&invite.mailbox()) })),
            )?,
            &[201],
        )?;
        let shown = (invite.link().to_string(), invite.qr_svg(), invite.expires);
        self.inviting = Some((invite, None));
        Ok(shown)
    }

    /// Whether the new device has answered: its name and the code to compare.
    pub fn invite_answer(&mut self, transport: &dyn Transport) -> Result<Option<(String, String)>> {
        let Some((invite, hello)) = self.inviting.as_mut() else {
            return Err(other("No device is being added."));
        };
        if let Some(hello) = hello {
            return Ok(Some((hello.name.clone(), invite.code(&hello.key))));
        }
        let reply = send(
            transport,
            "GET",
            &format!("/v1/pairing/{}/hello", hex(&invite.mailbox())),
            None,
            Vec::new(),
        )?;
        if reply.status == 204 {
            return Ok(None);
        }
        let reply = check(reply, &[200])?;
        let opened = invite.open_hello(&reply.body, now()).map_err(other)?;
        let shown = (opened.name.clone(), invite.code(&opened.key));
        *hello = Some(opened);
        Ok(Some(shown))
    }

    /// The person saw the same code on both devices: let the new one in.
    pub fn invite_confirm(&mut self, transport: &dyn Transport, store: &Value) -> Result<Synced> {
        let token = self.token(transport)?;
        let Some((invite, Some(hello))) = self.inviting.take() else {
            return Err(other("The new device hasn't answered yet."));
        };
        check(
            send(
                transport,
                "POST",
                &format!("/v1/vaults/{}/devices", hex(&self.vault)),
                Some(&token),
                json_body(
                    json!({ "device": hex(&hello.key.device), "boxKey": hex(&hello.key.box_key), "boxSignature": hex(&hello.key.signature) }),
                ),
            )?,
            &[201],
        )?;
        self.replica
            .add_device(&hello.key, &hello.name, now() as i64)?;
        let welcome = invite
            .welcome(&hello, &self.secrets.device, &self.secrets.keys)
            .map_err(other)?;
        check(
            send(
                transport,
                "PUT",
                &format!("/v1/pairing/{}/welcome", hex(&invite.mailbox())),
                Some(&token),
                welcome,
            )?,
            &[201],
        )?;
        let store = self.replica.projection(store);
        self.sync(transport, &store)
    }

    pub fn cancel_invite(&mut self) {
        self.inviting = None;
    }

    /// The recovery phrase works only if the vault has one; for showing in settings.
    pub fn has_recovery(&self) -> bool {
        self.replica.recovery().is_some()
    }
}

impl Joining {
    /// On the new device: answer an invite link (scanned or pasted).
    pub fn start(transport: &dyn Transport, link: &str, name: &str) -> Result<Joining> {
        let invite = Invite::parse(link).map_err(other)?;
        let device = DeviceKey::generate();
        let box_key = BoxKey::generate();
        let hello = invite
            .hello(&device, &box_key, name, now())
            .map_err(other)?;
        check(
            send(
                transport,
                "PUT",
                &format!("/v1/pairing/{}/hello", hex(&invite.mailbox())),
                None,
                hello,
            )?,
            &[201],
        )?;
        let code = invite.code(&SignedBoxKey::new(&device, &box_key));
        Ok(Joining {
            invite,
            device,
            box_key,
            name: name.to_string(),
            code,
        })
    }

    /// The relay this invite is for (to point the transport at).
    pub fn relay(&self) -> &str {
        &self.invite.relay
    }

    /// Once the other device confirms: this device's engine, ready to sync.
    /// Until then the joining comes back, to ask again in a moment.
    pub fn finish(self, transport: &dyn Transport) -> Result<std::result::Result<Engine, Joining>> {
        let reply = send(
            transport,
            "GET",
            &format!("/v1/pairing/{}/welcome", hex(&self.invite.mailbox())),
            None,
            Vec::new(),
        )?;
        if reply.status == 204 {
            return Ok(Err(self));
        }
        let reply = check(reply, &[200])?;
        let welcome = self
            .invite
            .open_welcome(&reply.body, &self.device, &self.box_key)
            .map_err(other)?;
        let replica = Replica::new(&self.device.id());
        let secrets = Secrets {
            device: self.device,
            box_key: self.box_key,
            keys: welcome.keys,
        };
        let mut engine = Engine::blank(
            self.invite.vault,
            &self.invite.relay,
            &self.name,
            secrets,
            replica,
        );
        engine.fresh = true;
        Ok(Ok(engine))
    }
}

/// Join with the recovery phrase, when no other device is at hand.
pub fn recover(
    transport: &dyn Transport,
    relay: &str,
    phrase: &RecoveryPhrase,
    name: &str,
) -> Result<Engine> {
    let lookup = phrase.lookup();
    let asked = check(
        send(
            transport,
            "POST",
            &format!("/v1/recovery/{}/challenge", hex(&lookup)),
            None,
            json_body(json!({})),
        )?,
        &[200],
    )?
    .json();
    let challenge = asked["challenge"]
        .as_str()
        .and_then(unhex)
        .ok_or_else(|| other("The sync server sent no challenge."))?;
    let device = DeviceKey::generate();
    let box_key = BoxKey::generate();
    let signed = SignedBoxKey::new(&device, &box_key);
    let signature = phrase
        .access_key()
        .sign(&[RECOVERY_CONTEXT, &lookup[..], &challenge, &device.id()].concat());
    let opened = check(
        send(
            transport,
            "POST",
            &format!("/v1/recovery/{}/open", hex(&lookup)),
            None,
            json_body(json!({
                "challenge": hex(&challenge),
                "signature": hex(&signature),
                "device": hex(&device.id()),
                "boxKey": hex(&signed.box_key),
                "boxSignature": hex(&signed.signature),
            })),
        )?,
        &[200],
    )?
    .json();
    let vault: VaultId = opened["vault"]
        .as_str()
        .and_then(unhex)
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or_else(|| other("The sync server sent no vault."))?;
    let sealed = opened["box"]
        .as_str()
        .and_then(unhex)
        .ok_or_else(|| other("The sync server sent no keys."))?;
    let keys = KeyBox::open_for_phrase(&sealed, phrase).map_err(other)?;
    let replica = Replica::new(&device.id());
    let mut engine = Engine::blank(
        vault,
        relay,
        name,
        Secrets {
            device,
            box_key,
            keys,
        },
        replica,
    );
    // The vault document lists devices; this one adds itself on its first sync.
    engine.fresh = true;
    engine.pending_device = Some(signed);
    Ok(engine)
}

fn fingerprint(store: &Value) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::digest(store.to_string().as_bytes()).into()
}

/// A three-way merge of JSON: `mine` changed `base` here, `current` holds
/// everyone else's changes. Where only one side changed, that change wins;
/// where both did, this device's does. Lists of items with ids merge item by
/// item, so a comment added here and one added elsewhere both stay. `None`
/// is "not there".
pub fn merge3(
    base: Option<&Value>,
    mine: Option<&Value>,
    current: Option<&Value>,
) -> Option<Value> {
    if mine == base {
        return current.cloned();
    }
    if current == base || current == mine {
        return mine.cloned();
    }
    match (base, mine, current) {
        (base, Some(Value::Object(mine)), Some(Value::Object(current))) => {
            let empty = serde_json::Map::new();
            let base = base.and_then(Value::as_object).unwrap_or(&empty);
            let mut out = serde_json::Map::new();
            let keys: std::collections::BTreeSet<&String> = base
                .keys()
                .chain(mine.keys())
                .chain(current.keys())
                .collect();
            for key in keys {
                if let Some(value) = merge3(base.get(key), mine.get(key), current.get(key)) {
                    out.insert(key.clone(), value);
                }
            }
            Some(Value::Object(out))
        }
        (base, Some(Value::Array(mine)), Some(Value::Array(current)))
            if mine
                .iter()
                .chain(current.iter())
                .all(|item| item["id"].is_string()) =>
        {
            let by_id = |items: &[Value]| -> BTreeMap<String, Value> {
                items
                    .iter()
                    .filter_map(|item| Some((item["id"].as_str()?.to_string(), item.clone())))
                    .collect()
            };
            let base = base
                .and_then(Value::as_array)
                .map(|items| by_id(items))
                .unwrap_or_default();
            let (mine_by, current_by) = (by_id(mine), by_id(current));
            let mut out = Vec::new();
            let order = current
                .iter()
                .chain(mine.iter())
                .filter_map(|item| item["id"].as_str());
            let mut done = std::collections::BTreeSet::new();
            for id in order {
                if !done.insert(id.to_string()) {
                    continue;
                }
                if let Some(value) = merge3(base.get(id), mine_by.get(id), current_by.get(id)) {
                    out.push(value);
                }
            }
            Some(Value::Array(out))
        }
        _ => mine.cloned(),
    }
}

/// Two stores hold the same data, ignoring fields that change on every save.
fn same_data(a: &Value, b: &Value) -> bool {
    let strip = |value: &Value| {
        let mut value = value.clone();
        if let Some(object) = value.as_object_mut() {
            object.remove("revision");
            object.remove("lastOpened");
        }
        value
    };
    strip(a) == strip(b)
}

/// Now, and a millisecond later, as ISO times (page versions are known by when).
fn iso_now() -> (String, String) {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_millis() as i64);
    (iso(millis), iso(millis + 1))
}

fn iso(millis: i64) -> String {
    let secs = millis.div_euclid(1000);
    let ms = millis.rem_euclid(1000);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Civil date from days since 1970 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{ms:03}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn three_way_merge_keeps_both_sides() {
        let base = json!({ "a": 1, "b": 1, "list": [{ "id": "x", "n": 1 }], "tags": ["p"] });
        let mine = json!({ "a": 2, "b": 1, "list": [{ "id": "x", "n": 1 }, { "id": "mine" }], "tags": ["p", "q"] });
        let current = json!({ "a": 1, "b": 3, "list": [{ "id": "x", "n": 5 }, { "id": "theirs" }], "tags": ["r"] });
        let merged = super::merge3(Some(&base), Some(&mine), Some(&current)).unwrap();
        assert_eq!(merged["a"], 2, "my change");
        assert_eq!(merged["b"], 3, "their change");
        assert_eq!(
            merged["list"],
            json!([{ "id": "x", "n": 5 }, { "id": "theirs" }, { "id": "mine" }])
        );
        assert_eq!(
            merged["tags"],
            json!(["p", "q"]),
            "both changed a plain list: mine"
        );
        // Removed here, changed there: removed. Removed there, untouched here: removed.
        let base = json!({ "list": [{ "id": "x" }, { "id": "y" }] });
        let mine = json!({ "list": [{ "id": "y" }] });
        let current = json!({ "list": [{ "id": "x", "n": 2 }] });
        let merged = super::merge3(Some(&base), Some(&mine), Some(&current)).unwrap();
        assert_eq!(merged["list"], json!([]));
    }
    #[test]
    fn iso_times() {
        assert_eq!(super::iso(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(super::iso(1_795_741_551_676), "2026-11-27T01:05:51.676Z");
        assert_eq!(super::iso(951_782_400_000), "2000-02-29T00:00:00.000Z");
    }
}
