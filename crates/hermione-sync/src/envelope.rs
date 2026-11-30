//! Sealed, signed envelopes: how a change leaves a device (decision 004, section 3).
//!
//! An envelope is a visible header, the sealed change bytes and the sending
//! device's Ed25519 signature over both. The relay can read the header (which
//! vault, document and device, the sequence number, the key epoch) and check
//! the signature, but not the contents. The header is also the sealed part's
//! associated data, so a ciphertext can't be moved to another document, device
//! or position without opening failing.
//!
//! Layout, numbers big-endian:
//!
//! ```text
//! "HMSE" version:u8 vault:[16] epoch:u32 seq:u64 device:[32] nonce:[24]
//! doc_len:u16 doc:[doc_len]          ← header, the associated data
//! sealed_len:u32 sealed:[sealed_len]  ← XChaCha20-Poly1305 of the padded change
//! signature:[64]                      ← Ed25519 over everything above
//! ```

use std::collections::BTreeMap;

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use hkdf::Hkdf;
use crate::random;
use sha2::Sha256;
use zeroize::{Zeroize, Zeroizing};

pub const VERSION: u8 = 1;
const MAGIC: &[u8; 4] = b"HMSE";
const SIGNATURE: usize = 64;
/// Sealed sizes the relay can see. Anything bigger rounds up to 64 KiB steps.
const BUCKETS: [usize; 5] = [256, 1024, 4096, 16384, 65536];
/// One envelope carries at most this much (an Automerge change is far smaller).
pub const MAX_PAYLOAD: usize = 8 * 1024 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub enum EnvelopeError {
    /// Not an envelope, cut short, or the lengths don't add up.
    Malformed,
    /// Made by a newer Hermione; update before syncing (decision 004, section 7).
    NewerFormat(u8),
    WrongVault,
    /// Signed by a device that isn't in the vault's device list (or was revoked).
    UnknownDevice,
    BadSignature,
    /// Sealed with a key epoch this device doesn't have.
    UnknownEpoch(u32),
    /// The signature checks but the contents don't open: wrong key, or changed.
    CantOpen,
    TooLarge,
}

impl std::fmt::Display for EnvelopeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            EnvelopeError::Malformed => f.write_str("That isn't a Hermione sync envelope."),
            EnvelopeError::NewerFormat(version) => write!(f, "This change was made by a newer Hermione (format {version}). Update to keep syncing."),
            EnvelopeError::WrongVault => f.write_str("This change belongs to a different vault."),
            EnvelopeError::UnknownDevice => f.write_str("This change comes from a device that isn't paired."),
            EnvelopeError::BadSignature => f.write_str("This change's signature doesn't match its device."),
            EnvelopeError::UnknownEpoch(epoch) => write!(f, "This change was sealed with key {epoch}, which this device doesn't have."),
            EnvelopeError::CantOpen => f.write_str("This change doesn't open with the vault key."),
            EnvelopeError::TooLarge => f.write_str("This change is too large to send."),
        }
    }
}

impl std::error::Error for EnvelopeError {}

/// A vault's random id: visible to the relay, and not secret.
pub type VaultId = [u8; 16];

pub fn new_vault_id() -> VaultId {
    let mut id = [0; 16];
    random::fill(&mut id);
    id
}

/// The secret every device of a vault shares. A new epoch starts with a fresh
/// key after a device is revoked; older keys stay so older changes still open.
#[derive(Clone)]
pub struct VaultKey {
    epoch: u32,
    secret: Zeroizing<[u8; 32]>,
}

impl VaultKey {
    pub fn generate(epoch: u32) -> VaultKey {
        let mut secret = Zeroizing::new([0; 32]);
        random::fill(secret.as_mut());
        VaultKey { epoch, secret }
    }

    /// From bytes kept in the keychain, or opened from a sealed copy.
    pub fn from_bytes(epoch: u32, mut bytes: [u8; 32]) -> VaultKey {
        let key = VaultKey {
            epoch,
            secret: Zeroizing::new(bytes),
        };
        bytes.zeroize();
        key
    }

    pub fn epoch(&self) -> u32 {
        self.epoch
    }

    /// The secret itself, for the keychain. Handle with care.
    pub fn secret(&self) -> &[u8; 32] {
        &self.secret
    }

    /// Each document gets its own key, so a key is never used across documents.
    fn cipher(&self, vault: &VaultId, doc: &str) -> XChaCha20Poly1305 {
        let mut key = Zeroizing::new([0; 32]);
        let hkdf = Hkdf::<Sha256>::new(Some(vault), self.secret.as_ref());
        hkdf.expand_multi_info(&[b"hermione/doc/v1/", doc.as_bytes()], key.as_mut())
            .expect("32 bytes is a valid HKDF length");
        XChaCha20Poly1305::new_from_slice(key.as_ref()).expect("keys are 32 bytes")
    }
}

/// Every vault key this device holds, by epoch.
#[derive(Default, Clone)]
pub struct Keyring {
    keys: BTreeMap<u32, VaultKey>,
}

impl Keyring {
    pub fn new(key: VaultKey) -> Keyring {
        let mut ring = Keyring::default();
        ring.add(key);
        ring
    }

    pub fn add(&mut self, key: VaultKey) {
        self.keys.insert(key.epoch, key);
    }

    /// Every key, oldest epoch first.
    pub fn all(&self) -> impl Iterator<Item = &VaultKey> {
        self.keys.values()
    }

    /// The newest key: the one new envelopes are sealed with.
    pub fn current(&self) -> Option<&VaultKey> {
        self.keys.values().next_back()
    }
}

/// A device's identity: its Ed25519 signing key. Its public key is its id,
/// and also its Automerge actor, so a change names the device that made it.
pub struct DeviceKey(SigningKey);

/// A device's public key, as 32 bytes.
pub type DeviceId = [u8; 32];

impl DeviceKey {
    pub fn generate() -> DeviceKey {
        DeviceKey(SigningKey::from_bytes(&random::bytes32()))
    }

    pub fn from_bytes(secret: &[u8; 32]) -> DeviceKey {
        DeviceKey(SigningKey::from_bytes(secret))
    }

    /// The secret itself, for the keychain.
    pub fn secret(&self) -> Zeroizing<[u8; 32]> {
        Zeroizing::new(self.0.to_bytes())
    }

    /// Sign something other than an envelope, such as a relay's sign-in challenge.
    pub fn sign(&self, message: &[u8]) -> [u8; 64] {
        self.0.sign(message).to_bytes()
    }

    pub fn id(&self) -> DeviceId {
        self.0.verifying_key().to_bytes()
    }
}

/// The devices whose envelopes are accepted: the vault's device list.
///
/// A revoked device stays listed with the key epoch that started when it was
/// revoked: what it sealed before then still opens (other devices may not
/// have merged it yet), and nothing sealed with a later key is accepted from it.
#[derive(Default, Clone, Debug)]
pub struct Devices {
    ids: BTreeMap<DeviceId, Option<u32>>,
}

impl Devices {
    /// Add a device. Adding one that was revoked doesn't bring it back.
    pub fn add(&mut self, device: DeviceId) {
        self.ids.entry(device).or_insert(None);
    }

    /// Forget a device entirely: nothing from it is accepted.
    pub fn revoke(&mut self, device: &DeviceId) {
        self.ids.remove(device);
    }

    /// The device was revoked when key epoch `epoch` started.
    pub fn revoke_from(&mut self, device: DeviceId, epoch: u32) {
        let entry = self.ids.entry(device).or_insert(Some(epoch));
        // Two devices revoking it at once: the earlier epoch holds.
        *entry = Some(entry.map_or(epoch, |from| from.min(epoch)));
    }

    /// A current, unrevoked device.
    pub fn contains(&self, device: &DeviceId) -> bool {
        matches!(self.ids.get(device), Some(None))
    }

    /// Whether an envelope from `device` sealed with `epoch` is accepted.
    pub fn accepts(&self, device: &DeviceId, epoch: u32) -> bool {
        match self.ids.get(device) {
            Some(None) => true,
            Some(Some(from)) => epoch < *from,
            None => false,
        }
    }
}

/// What the header says, readable without any key.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    pub version: u8,
    pub vault: VaultId,
    pub epoch: u32,
    /// Per device and document, counting from 1 with no gaps.
    pub seq: u64,
    pub device: DeviceId,
    pub nonce: [u8; 24],
    /// "vault", "project/<id>" or "page/<id>".
    pub doc: String,
}

impl Header {
    fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(4 + 1 + 16 + 4 + 8 + 32 + 24 + 2 + self.doc.len());
        out.extend_from_slice(MAGIC);
        out.push(self.version);
        out.extend_from_slice(&self.vault);
        out.extend_from_slice(&self.epoch.to_be_bytes());
        out.extend_from_slice(&self.seq.to_be_bytes());
        out.extend_from_slice(&self.device);
        out.extend_from_slice(&self.nonce);
        out.extend_from_slice(&(self.doc.len() as u16).to_be_bytes());
        out.extend_from_slice(self.doc.as_bytes());
        out
    }
}

/// An envelope pulled apart, before anything is checked.
struct Parts<'a> {
    header: Header,
    /// The header as sent: the associated data.
    header_bytes: &'a [u8],
    sealed: &'a [u8],
    /// Everything the signature covers.
    signed: &'a [u8],
    signature: [u8; SIGNATURE],
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, count: usize) -> Result<&'a [u8], EnvelopeError> {
        let end = self
            .at
            .checked_add(count)
            .filter(|end| *end <= self.bytes.len())
            .ok_or(EnvelopeError::Malformed)?;
        let out = &self.bytes[self.at..end];
        self.at = end;
        Ok(out)
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], EnvelopeError> {
        Ok(self.take(N)?.try_into().expect("take returns N bytes"))
    }
}

fn parse(bytes: &[u8]) -> Result<Parts<'_>, EnvelopeError> {
    let mut read = Reader { bytes, at: 0 };
    if read.take(4)? != MAGIC {
        return Err(EnvelopeError::Malformed);
    }
    let version = read.array::<1>()?[0];
    if version > VERSION {
        return Err(EnvelopeError::NewerFormat(version));
    }
    if version == 0 {
        return Err(EnvelopeError::Malformed);
    }
    let vault = read.array()?;
    let epoch = u32::from_be_bytes(read.array()?);
    let seq = u64::from_be_bytes(read.array()?);
    let device = read.array()?;
    let nonce = read.array()?;
    let doc_len = u16::from_be_bytes(read.array()?) as usize;
    let doc = std::str::from_utf8(read.take(doc_len)?)
        .map_err(|_| EnvelopeError::Malformed)?
        .to_string();
    let header_end = read.at;
    let sealed_len = u32::from_be_bytes(read.array()?) as usize;
    let sealed = read.take(sealed_len)?;
    let signed_end = read.at;
    let signature = read.array()?;
    if read.at != bytes.len() {
        return Err(EnvelopeError::Malformed);
    }
    Ok(Parts {
        header: Header {
            version,
            vault,
            epoch,
            seq,
            device,
            nonce,
            doc,
        },
        header_bytes: &bytes[..header_end],
        sealed,
        signed: &bytes[..signed_end],
        signature,
    })
}

/// The padded size for `length` bytes of payload plus its length prefix.
fn padded(length: usize) -> usize {
    let needed = length + 4;
    BUCKETS
        .iter()
        .copied()
        .find(|size| *size >= needed)
        .unwrap_or_else(|| needed.div_ceil(65536) * 65536)
}

fn pad(payload: &[u8]) -> Zeroizing<Vec<u8>> {
    let mut out = Zeroizing::new(Vec::with_capacity(padded(payload.len())));
    out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    out.extend_from_slice(payload);
    out.resize(padded(payload.len()), 0);
    out
}

fn unpad(padded: &[u8]) -> Result<Vec<u8>, EnvelopeError> {
    let length = u32::from_be_bytes(
        padded
            .get(..4)
            .ok_or(EnvelopeError::CantOpen)?
            .try_into()
            .expect("4 bytes"),
    ) as usize;
    let payload = padded.get(4..4 + length).ok_or(EnvelopeError::CantOpen)?;
    Ok(payload.to_vec())
}

/// Seal `payload` (Automerge change bytes) for document `doc` and sign it.
pub fn seal(
    vault: &VaultId,
    doc: &str,
    seq: u64,
    device: &DeviceKey,
    key: &VaultKey,
    payload: &[u8],
) -> Result<Vec<u8>, EnvelopeError> {
    if payload.len() > MAX_PAYLOAD || doc.len() > u16::MAX as usize {
        return Err(EnvelopeError::TooLarge);
    }
    let mut nonce = [0; 24];
    random::fill(&mut nonce);
    let header = Header {
        version: VERSION,
        vault: *vault,
        epoch: key.epoch,
        seq,
        device: device.id(),
        nonce,
        doc: doc.to_string(),
    };
    let header_bytes = header.encode();
    let plaintext = pad(payload);
    let sealed = key
        .cipher(vault, doc)
        .encrypt(
            &XNonce::try_from(&(&nonce)[..]).expect("nonces are 24 bytes"),
            Payload {
                msg: &plaintext,
                aad: &header_bytes,
            },
        )
        .map_err(|_| EnvelopeError::TooLarge)?;
    let mut out = header_bytes;
    out.extend_from_slice(&(sealed.len() as u32).to_be_bytes());
    out.extend_from_slice(&sealed);
    let signature = device.0.sign(&out);
    out.extend_from_slice(&signature.to_bytes());
    Ok(out)
}

/// `allowed`: whether the device list accepts this envelope's device (and epoch).
fn check_signature(parts: &Parts<'_>, allowed: bool) -> Result<(), EnvelopeError> {
    if !allowed {
        return Err(EnvelopeError::UnknownDevice);
    }
    let key =
        VerifyingKey::from_bytes(&parts.header.device).map_err(|_| EnvelopeError::UnknownDevice)?;
    key.verify_strict(parts.signed, &Signature::from_bytes(&parts.signature))
        .map_err(|_| EnvelopeError::BadSignature)
}

/// Read an envelope's header, checking nothing. For sorting and storing
/// envelopes (nearby sync keeps a log of them); [`open`] does the checking.
pub fn header(bytes: &[u8]) -> Result<Header, EnvelopeError> {
    Ok(parse(bytes)?.header)
}

/// What the relay does: read the header and check the signature, with no key.
pub fn verify(bytes: &[u8], vault: &VaultId, devices: &Devices) -> Result<Header, EnvelopeError> {
    let parts = parse(bytes)?;
    if parts.header.vault != *vault {
        return Err(EnvelopeError::WrongVault);
    }
    // The relay takes envelopes only from current devices.
    check_signature(&parts, devices.contains(&parts.header.device))?;
    Ok(parts.header)
}

/// An envelope that checked out.
#[derive(Debug)]
pub struct Opened {
    pub header: Header,
    pub payload: Vec<u8>,
}

/// Check and open an envelope: right vault, a paired device, a good signature, a known key.
pub fn open(
    bytes: &[u8],
    vault: &VaultId,
    devices: &Devices,
    keys: &Keyring,
) -> Result<Opened, EnvelopeError> {
    let parts = parse(bytes)?;
    if parts.header.vault != *vault {
        return Err(EnvelopeError::WrongVault);
    }
    check_signature(
        &parts,
        devices.accepts(&parts.header.device, parts.header.epoch),
    )?;
    let key = keys
        .keys
        .get(&parts.header.epoch)
        .ok_or(EnvelopeError::UnknownEpoch(parts.header.epoch))?;
    let plaintext = Zeroizing::new(
        key.cipher(vault, &parts.header.doc)
            .decrypt(
                &XNonce::try_from(&(&parts.header.nonce)[..]).expect("nonces are 24 bytes"),
                Payload {
                    msg: parts.sealed,
                    aad: parts.header_bytes,
                },
            )
            .map_err(|_| EnvelopeError::CantOpen)?,
    );
    Ok(Opened {
        payload: unpad(&plaintext)?,
        header: parts.header,
    })
}

/// What a sequence number says about delivery.
#[derive(Debug, PartialEq, Eq)]
pub enum Arrival {
    /// The next one expected.
    Next,
    /// Already seen; merging it again changes nothing.
    Repeat,
    /// Some before it haven't arrived: the relay or the network held them back.
    Gap { missing: std::ops::Range<u64> },
}

/// The last sequence number seen per device and document, so gaps show.
#[derive(Default, Clone, Debug)]
pub struct Sequences {
    seen: BTreeMap<(DeviceId, String), u64>,
}

impl Sequences {
    /// Note an arrival. A gap is remembered as a gap until the missing ones come.
    pub fn arrive(&mut self, header: &Header) -> Arrival {
        let last = self
            .seen
            .entry((header.device, header.doc.clone()))
            .or_insert(0);
        if header.seq <= *last {
            Arrival::Repeat
        } else if header.seq == *last + 1 {
            *last = header.seq;
            Arrival::Next
        } else {
            Arrival::Gap {
                missing: *last + 1..header.seq,
            }
        }
    }

    /// As JSON, to keep between runs: `[[device hex, doc, last], ...]`.
    pub fn to_json(&self) -> serde_json::Value {
        serde_json::Value::Array(
            self.seen
                .iter()
                .map(|((device, doc), last)| {
                    let hex: String = device.iter().map(|byte| format!("{byte:02x}")).collect();
                    serde_json::json!([hex, doc, last])
                })
                .collect(),
        )
    }

    pub fn from_json(value: &serde_json::Value) -> Sequences {
        let mut seen = BTreeMap::new();
        for item in value.as_array().into_iter().flatten() {
            let (Some(hex), Some(doc), Some(last)) =
                (item[0].as_str(), item[1].as_str(), item[2].as_u64())
            else {
                continue;
            };
            let bytes: Option<Vec<u8>> = (0..hex.len())
                .step_by(2)
                .map(|at| u8::from_str_radix(hex.get(at..at + 2)?, 16).ok())
                .collect();
            if let Some(device) = bytes.and_then(|bytes| DeviceId::try_from(bytes).ok()) {
                seen.insert((device, doc.to_string()), last);
            }
        }
        Sequences { seen }
    }

    /// The last in-order number seen from `device` for `doc` (0 if none).
    pub fn last(&self, device: &DeviceId, doc: &str) -> u64 {
        self.seen
            .get(&(*device, doc.to_string()))
            .copied()
            .unwrap_or(0)
    }
}
