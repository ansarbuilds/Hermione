//! E7: sync between devices on the same Wi-Fi, with no internet and no relay.
//!
//! Devices find each other by a small UDP broadcast ([`Beacon`]) and then talk
//! over one TCP connection ([`exchange_as_client`], [`exchange_as_server`]):
//!
//! 1. Each side says who it is and sends a fresh random nonce.
//! 2. Each side signs the other's nonce with its device key. A device that
//!    isn't on the trusted list (or was removed) is turned away here.
//! 3. The client sends a summary of the envelopes it holds; the server sends
//!    back its own summary and every envelope the client lacks; the client
//!    then sends every envelope the server lacks.
//!
//! Only envelopes travel, the same sealed and signed ones the relay carries,
//! so the connection itself needs no encryption: someone on the network sees
//! device ids, document ids and sizes, never content, and can't change or
//! forge anything. Each device keeps an [`EnvelopeLog`] of the envelopes it
//! holds (its own and others'), so it can pass on a third device's changes too.
//!
//! The beacon carries a tag derived from the vault key, so only devices of the
//! same vault recognise each other, and strangers learn nothing they could
//! follow from one network to another apart from the device id.

use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, UdpSocket};
use std::time::{Duration, Instant};

use ed25519_dalek::{Signature, VerifyingKey};
use hkdf::Hkdf;
use rand_core::{OsRng, RngCore};
use sha2::Sha256;

use crate::envelope::{self, DeviceId, DeviceKey, Devices, Keyring, VaultId};

/// The UDP port beacons go to.
pub const BEACON_PORT: u16 = 47_820;

const BEACON_MAGIC: &[u8; 4] = b"HMNB";
const HELLO_MAGIC: &[u8; 4] = b"HMNH";
const VERSION: u8 = 1;
const TAG: usize = 16;
const BEACON_LEN: usize = 4 + 1 + TAG + 32 + 2;
/// The most one message may hold: a summary or one envelope.
const MAX_FRAME: usize = envelope::MAX_PAYLOAD + 64 * 1024;
/// How long a quiet connection is given before it's dropped.
const TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug)]
pub enum NearbyError {
    Io(std::io::Error),
    /// The other side spoke something other than this protocol.
    Malformed,
    /// The other side isn't a current device of this vault.
    Untrusted,
    /// Its signature didn't check out.
    BadSignature,
}

impl std::fmt::Display for NearbyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            NearbyError::Io(error) => write!(f, "Nearby connection failed: {error}"),
            NearbyError::Malformed => f.write_str("The nearby device sent something unreadable."),
            NearbyError::Untrusted => f.write_str("That device isn't one of this vault's devices."),
            NearbyError::BadSignature => {
                f.write_str("The nearby device's signature didn't check out.")
            }
        }
    }
}

impl std::error::Error for NearbyError {}

impl From<std::io::Error> for NearbyError {
    fn from(error: std::io::Error) -> Self {
        NearbyError::Io(error)
    }
}

pub type Result<T> = std::result::Result<T, NearbyError>;

/// Every envelope this device holds, by sender, document and number.
///
/// Once a snapshot holds a document (E11), its envelopes are let go
/// ([`EnvelopeLog::trim_doc`]): a floor per sender and document remembers how
/// far, so they aren't taken back from a device that still holds them. A
/// device that's further behind than that catches up from the relay's snapshot.
#[derive(Default, Clone, Debug)]
pub struct EnvelopeLog {
    envelopes: BTreeMap<(DeviceId, String), BTreeMap<u64, Vec<u8>>>,
    floors: BTreeMap<(DeviceId, String), u64>,
}

/// For each sender and document, the highest number held with none missing
/// below it, counting from the floor (or from the first held, when the ones
/// before it came in a snapshot).
pub type Summary = BTreeMap<(DeviceId, String), u64>;

impl EnvelopeLog {
    /// Keep an envelope. Add only envelopes that opened and merged (or this
    /// device's own); returns false for one already held or unreadable.
    pub fn add(&mut self, bytes: Vec<u8>) -> bool {
        let Ok(header) = envelope::header(&bytes) else {
            return false;
        };
        let key = (header.device, header.doc);
        if header.seq <= self.floors.get(&key).copied().unwrap_or(0) {
            return false;
        }
        let held = self.envelopes.entry(key).or_default();
        if held.contains_key(&header.seq) {
            return false;
        }
        held.insert(header.seq, bytes);
        true
    }

    pub fn len(&self) -> usize {
        self.envelopes.values().map(BTreeMap::len).sum()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn summary(&self) -> Summary {
        let mut out: Summary = self.floors.clone();
        for (key, held) in &self.envelopes {
            let mut top = self.floors.get(key).copied().unwrap_or(0);
            if let Some(first) = held.keys().next() {
                top = top.max(first - 1);
            }
            while held.contains_key(&(top + 1)) {
                top += 1;
            }
            out.insert(key.clone(), top);
        }
        out
    }

    /// What a device with `theirs` lacks, in order.
    pub fn missing_for(&self, theirs: &Summary) -> Vec<Vec<u8>> {
        let mut out = Vec::new();
        for (key, held) in &self.envelopes {
            let have = theirs.get(key).copied().unwrap_or(0);
            out.extend(held.range(have + 1..).map(|(_, bytes)| bytes.clone()));
        }
        out
    }

    /// One sender's envelopes numbered above `after[doc]`, by document and in
    /// order: what this device sealed that the relay hasn't taken yet.
    pub fn from_sender_after(
        &self,
        device: &DeviceId,
        after: &BTreeMap<String, u64>,
    ) -> BTreeMap<String, Vec<(u64, Vec<u8>)>> {
        let mut out = BTreeMap::new();
        for ((sender, doc), held) in &self.envelopes {
            if sender != device {
                continue;
            }
            let from = after.get(doc).copied().unwrap_or(0);
            let rest: Vec<(u64, Vec<u8>)> = held
                .range(from + 1..)
                .map(|(seq, bytes)| (*seq, bytes.clone()))
                .collect();
            if !rest.is_empty() {
                out.insert(doc.clone(), rest);
            }
        }
        out
    }

    /// Drop a sender's envelopes up to `seq` for a document: once a snapshot
    /// holds them (E11), no device needs them one by one.
    pub fn forget_through(&mut self, device: &DeviceId, doc: &str, seq: u64) {
        let key = (*device, doc.to_string());
        if let Some(held) = self.envelopes.get_mut(&key) {
            held.retain(|number, _| *number > seq);
            if held.is_empty() {
                self.envelopes.remove(&key);
            }
        }
        let floor = self.floors.entry(key).or_insert(0);
        *floor = (*floor).max(seq);
    }

    /// A snapshot now holds `doc`: let go of every other device's envelopes
    /// for it (they all merged here, so the snapshot has them), and of this
    /// device's own up to `own_through`, the last the relay took. Its later
    /// ones stay until they're uploaded. Returns how many were let go.
    pub fn trim_doc(&mut self, doc: &str, me: &DeviceId, own_through: u64) -> usize {
        let before = self.len();
        let senders: Vec<(DeviceId, u64)> = self
            .envelopes
            .iter()
            .filter(|((_, held_doc), _)| held_doc == doc)
            .map(|((device, _), held)| (*device, held.keys().next_back().copied().unwrap_or(0)))
            .collect();
        for (device, last) in senders {
            let through = if device == *me { own_through } else { last };
            self.forget_through(&device, doc, through);
        }
        before - self.len()
    }

    /// The floors as JSON, to keep next to the log: `[[device hex, doc, seq], ...]`.
    pub fn floors_json(&self) -> serde_json::Value {
        serde_json::Value::Array(
            self.floors
                .iter()
                .map(|((device, doc), seq)| {
                    let hex: String = device.iter().map(|byte| format!("{byte:02x}")).collect();
                    serde_json::json!([hex, doc, seq])
                })
                .collect(),
        )
    }

    /// Put back floors kept with [`EnvelopeLog::floors_json`].
    pub fn load_floors(&mut self, value: &serde_json::Value) {
        for item in value.as_array().into_iter().flatten() {
            let (Some(hex), Some(doc), Some(seq)) =
                (item[0].as_str(), item[1].as_str(), item[2].as_u64())
            else {
                continue;
            };
            let bytes: Option<Vec<u8>> = (0..hex.len())
                .step_by(2)
                .map(|at| u8::from_str_radix(hex.get(at..at + 2)?, 16).ok())
                .collect();
            if let Some(device) = bytes.and_then(|bytes| DeviceId::try_from(bytes).ok()) {
                self.forget_through(&device, doc, seq);
            }
        }
    }

    /// The log as one blob, to keep on disk.
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::new();
        for held in self.envelopes.values() {
            for bytes in held.values() {
                out.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
                out.extend_from_slice(bytes);
            }
        }
        out
    }

    pub fn from_bytes(mut bytes: &[u8]) -> EnvelopeLog {
        let mut log = EnvelopeLog::default();
        while bytes.len() >= 4 {
            let len = u32::from_be_bytes(bytes[..4].try_into().unwrap()) as usize;
            if bytes.len() < 4 + len {
                break;
            }
            log.add(bytes[4..4 + len].to_vec());
            bytes = &bytes[4 + len..];
        }
        log
    }
}

/// The tag that lets devices of one vault recognise each other's beacons.
fn tag(vault: &VaultId, key: &envelope::VaultKey) -> [u8; TAG] {
    let mut out = [0u8; TAG];
    Hkdf::<Sha256>::new(Some(vault), key.secret())
        .expand(b"hermione nearby beacon v1", &mut out)
        .expect("16 bytes is a valid HKDF length");
    out
}

/// "I'm here, and I take connections on this port."
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Beacon {
    pub tag: [u8; TAG],
    pub device: DeviceId,
    pub port: u16,
}

impl Beacon {
    pub fn new(vault: &VaultId, keys: &Keyring, device: &DeviceKey, port: u16) -> Option<Beacon> {
        Some(Beacon {
            tag: tag(vault, keys.current()?),
            device: device.id(),
            port,
        })
    }

    /// The same, from the device's id alone.
    pub fn for_device(
        vault: &VaultId,
        keys: &Keyring,
        device: &DeviceId,
        port: u16,
    ) -> Option<Beacon> {
        Some(Beacon {
            tag: tag(vault, keys.current()?),
            device: *device,
            port,
        })
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(BEACON_LEN);
        out.extend_from_slice(BEACON_MAGIC);
        out.push(VERSION);
        out.extend_from_slice(&self.tag);
        out.extend_from_slice(&self.device);
        out.extend_from_slice(&self.port.to_be_bytes());
        out
    }

    pub fn parse(bytes: &[u8]) -> Option<Beacon> {
        if bytes.len() != BEACON_LEN || &bytes[..4] != BEACON_MAGIC || bytes[4] != VERSION {
            return None;
        }
        Some(Beacon {
            tag: bytes[5..5 + TAG].try_into().ok()?,
            device: bytes[5 + TAG..5 + TAG + 32].try_into().ok()?,
            port: u16::from_be_bytes(bytes[5 + TAG + 32..].try_into().ok()?),
        })
    }

    /// Whether this beacon is from another device of this vault (any epoch
    /// this device knows, so a device that missed a key change is still found).
    pub fn is_ours(&self, vault: &VaultId, keys: &Keyring, me: &DeviceId) -> bool {
        self.device != *me && keys.all().any(|key| tag(vault, key) == self.tag)
    }
}

/// Send a beacon to everyone on the local network.
pub fn announce(socket: &UdpSocket, beacon: &Beacon) -> Result<()> {
    socket.set_broadcast(true)?;
    socket.send_to(&beacon.to_bytes(), ("255.255.255.255", BEACON_PORT))?;
    Ok(())
}

/// Listen for beacons from this vault's other devices for `wait`. Returns
/// where each device can be reached, once per device.
pub fn discover(
    socket: &UdpSocket,
    wait: Duration,
    vault: &VaultId,
    keys: &Keyring,
    me: &DeviceId,
) -> Result<Vec<(DeviceId, SocketAddr)>> {
    let until = Instant::now() + wait;
    let mut found: Vec<(DeviceId, SocketAddr)> = Vec::new();
    let mut buffer = [0u8; 256];
    while let Some(left) = until.checked_duration_since(Instant::now()) {
        if left.is_zero() {
            break;
        }
        socket.set_read_timeout(Some(left))?;
        let (len, from) = match socket.recv_from(&mut buffer) {
            Ok(got) => got,
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                break
            }
            Err(error) => return Err(error.into()),
        };
        if let Some(beacon) = Beacon::parse(&buffer[..len]) {
            if beacon.is_ours(vault, keys, me) && !found.iter().any(|(d, _)| *d == beacon.device) {
                found.push((beacon.device, SocketAddr::new(from.ip(), beacon.port)));
            }
        }
    }
    Ok(found)
}

/// What a device needs to sync with a nearby one.
pub struct Local<'a> {
    pub vault: &'a VaultId,
    pub device: &'a DeviceKey,
    /// The vault's current devices: anyone else is turned away.
    pub devices: &'a Devices,
}

/// What came back from a nearby device.
#[derive(Debug)]
pub struct Exchanged {
    pub peer: DeviceId,
    /// Envelopes this device lacked. Hand them to [`crate::exchange::receive`],
    /// then add the ones that merged to the log.
    pub received: Vec<Vec<u8>>,
    /// How many this device sent.
    pub sent: usize,
}

fn write_frame(stream: &mut impl Write, bytes: &[u8]) -> Result<()> {
    stream.write_all(&(bytes.len() as u32).to_be_bytes())?;
    stream.write_all(bytes)?;
    Ok(())
}

fn read_frame(stream: &mut impl Read) -> Result<Vec<u8>> {
    let mut len = [0u8; 4];
    stream.read_exact(&mut len)?;
    let len = u32::from_be_bytes(len) as usize;
    if len > MAX_FRAME {
        return Err(NearbyError::Malformed);
    }
    let mut out = vec![0u8; len];
    stream.read_exact(&mut out)?;
    Ok(out)
}

fn signed_message(vault: &VaultId, nonce: &[u8; 32], signer: &DeviceId) -> Vec<u8> {
    let mut out = b"hermione nearby v1".to_vec();
    out.extend_from_slice(vault);
    out.extend_from_slice(nonce);
    out.extend_from_slice(signer);
    out
}

/// Steps 1 and 2: both sides prove who they are. Returns the peer's id.
fn handshake(stream: &mut (impl Read + Write), local: &Local) -> Result<DeviceId> {
    let me = local.device.id();
    let mut nonce = [0u8; 32];
    OsRng.fill_bytes(&mut nonce);
    let mut hello = HELLO_MAGIC.to_vec();
    hello.push(VERSION);
    hello.extend_from_slice(local.vault);
    hello.extend_from_slice(&me);
    hello.extend_from_slice(&nonce);
    write_frame(stream, &hello)?;

    let theirs = read_frame(stream)?;
    if theirs.len() != 4 + 1 + 16 + 32 + 32 || &theirs[..4] != HELLO_MAGIC || theirs[4] != VERSION {
        return Err(NearbyError::Malformed);
    }
    if theirs[5..21] != local.vault[..] {
        return Err(NearbyError::Untrusted);
    }
    let peer: DeviceId = theirs[21..53].try_into().unwrap();
    let their_nonce: [u8; 32] = theirs[53..85].try_into().unwrap();
    if peer == me || !local.devices.contains(&peer) {
        return Err(NearbyError::Untrusted);
    }

    write_frame(
        stream,
        &local
            .device
            .sign(&signed_message(local.vault, &their_nonce, &me)),
    )?;
    let signature = read_frame(stream)?;
    let signature: [u8; 64] = signature.try_into().map_err(|_| NearbyError::Malformed)?;
    VerifyingKey::from_bytes(&peer)
        .map_err(|_| NearbyError::BadSignature)?
        .verify_strict(
            &signed_message(local.vault, &nonce, &peer),
            &Signature::from_bytes(&signature),
        )
        .map_err(|_| NearbyError::BadSignature)?;
    Ok(peer)
}

fn encode_summary(summary: &Summary) -> Vec<u8> {
    let mut out = Vec::new();
    for ((device, doc), seq) in summary {
        out.extend_from_slice(device);
        out.extend_from_slice(&(doc.len() as u16).to_be_bytes());
        out.extend_from_slice(doc.as_bytes());
        out.extend_from_slice(&seq.to_be_bytes());
    }
    out
}

fn decode_summary(mut bytes: &[u8]) -> Result<Summary> {
    let mut out = Summary::new();
    while !bytes.is_empty() {
        if bytes.len() < 34 {
            return Err(NearbyError::Malformed);
        }
        let device: DeviceId = bytes[..32].try_into().unwrap();
        let len = u16::from_be_bytes([bytes[32], bytes[33]]) as usize;
        if bytes.len() < 34 + len + 8 {
            return Err(NearbyError::Malformed);
        }
        let doc = std::str::from_utf8(&bytes[34..34 + len])
            .map_err(|_| NearbyError::Malformed)?
            .to_string();
        let seq = u64::from_be_bytes(bytes[34 + len..34 + len + 8].try_into().unwrap());
        out.insert((device, doc), seq);
        bytes = &bytes[34 + len + 8..];
    }
    Ok(out)
}

fn send_envelopes(stream: &mut impl Write, envelopes: &[Vec<u8>]) -> Result<()> {
    write_frame(stream, &(envelopes.len() as u32).to_be_bytes())?;
    for bytes in envelopes {
        write_frame(stream, bytes)?;
    }
    Ok(())
}

fn read_envelopes(stream: &mut impl Read) -> Result<Vec<Vec<u8>>> {
    let count: [u8; 4] = read_frame(stream)?
        .try_into()
        .map_err(|_| NearbyError::Malformed)?;
    (0..u32::from_be_bytes(count))
        .map(|_| read_frame(stream))
        .collect()
}

/// The side that connected. The two sides take turns, so neither waits on
/// the other with a full buffer.
pub fn exchange_as_client(
    stream: &mut (impl Read + Write),
    local: &Local,
    log: &EnvelopeLog,
) -> Result<Exchanged> {
    let peer = handshake(stream, local)?;
    write_frame(stream, &encode_summary(&log.summary()))?;
    let theirs = decode_summary(&read_frame(stream)?)?;
    let received = read_envelopes(stream)?;
    let sending = log.missing_for(&theirs);
    send_envelopes(stream, &sending)?;
    stream.flush()?;
    Ok(Exchanged {
        peer,
        received,
        sent: sending.len(),
    })
}

/// The side that was connected to.
pub fn exchange_as_server(
    stream: &mut (impl Read + Write),
    local: &Local,
    log: &EnvelopeLog,
) -> Result<Exchanged> {
    let peer = handshake(stream, local)?;
    let theirs = decode_summary(&read_frame(stream)?)?;
    write_frame(stream, &encode_summary(&log.summary()))?;
    let sending = log.missing_for(&theirs);
    send_envelopes(stream, &sending)?;
    stream.flush()?;
    let received = read_envelopes(stream)?;
    Ok(Exchanged {
        peer,
        received,
        sent: sending.len(),
    })
}

/// Connect to a nearby device and sync.
pub fn sync_with(address: SocketAddr, local: &Local, log: &EnvelopeLog) -> Result<Exchanged> {
    let mut stream = TcpStream::connect_timeout(&address, TIMEOUT)?;
    stream.set_read_timeout(Some(TIMEOUT))?;
    stream.set_write_timeout(Some(TIMEOUT))?;
    stream.set_nodelay(true)?;
    exchange_as_client(&mut stream, local, log)
}

/// Answer one device that connected.
pub fn answer(mut stream: TcpStream, local: &Local, log: &EnvelopeLog) -> Result<Exchanged> {
    stream.set_read_timeout(Some(TIMEOUT))?;
    stream.set_write_timeout(Some(TIMEOUT))?;
    stream.set_nodelay(true)?;
    exchange_as_server(&mut stream, local, log)
}
