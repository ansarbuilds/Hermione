//! E10: attachments, sealed in parts and fetched only when opened.
//!
//! An attachment's file isn't in the documents; its record carries a `blob`
//! name. The name is a keyed hash (HMAC-SHA256 under a key from the vault key)
//! of the file, so the relay can't tell a known file by its hash, and two
//! copies of one file are stored once. The file is cut into parts of up to
//! [`PART`] bytes, each sealed and signed as an envelope called
//! `blob/<name>/<parts>` and numbered from 1, so a phone can fetch one part at
//! a time and the relay can check every part without opening it.

use hkdf::Hkdf;
use sha2::Sha256;

use crate::envelope::{self, DeviceKey, Devices, Keyring, VaultId, VaultKey};
use crate::{Error, Result};

/// The most one part holds.
pub const PART: usize = 4 << 20;
/// The most parts one attachment may have (4 GiB).
pub const MAX_PARTS: u64 = 1024;
pub const BLOB_PREFIX: &str = "blob/";

fn name_with(vault: &VaultId, key: &VaultKey, bytes: &[u8]) -> String {
    let mut name_key = [0u8; 32];
    Hkdf::<Sha256>::new(Some(vault), key.secret())
        .expand(b"hermione blob name v1", &mut name_key)
        .expect("32 bytes is a valid HKDF length");
    // HKDF's extract step is HMAC-SHA256(salt, input).
    let (mac, _) = Hkdf::<Sha256>::extract(Some(&name_key), bytes);
    mac.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The name an attachment's file is stored under, with the current key.
pub fn blob_name(vault: &VaultId, keys: &Keyring, bytes: &[u8]) -> Option<String> {
    Some(name_with(vault, keys.current()?, bytes))
}

/// What a part's envelope is called, and which part of how many it is.
pub fn part_doc(name: &str, parts: u64) -> String {
    format!("{BLOB_PREFIX}{name}/{parts}")
}

/// Read `blob/<name>/<parts>` back.
pub fn parse_part_doc(doc: &str) -> Option<(String, u64)> {
    let (name, parts) = doc.strip_prefix(BLOB_PREFIX)?.split_once('/')?;
    let parts: u64 = parts.parse().ok()?;
    let hex = name.len() == 64 && name.bytes().all(|byte| byte.is_ascii_hexdigit());
    (hex && (1..=MAX_PARTS).contains(&parts)).then(|| (name.to_string(), parts))
}

/// Seal a file: its name and its parts, in order.
pub fn seal_blob(
    vault: &VaultId,
    keys: &Keyring,
    device: &DeviceKey,
    bytes: &[u8],
) -> Result<(String, Vec<Vec<u8>>)> {
    let key = keys
        .current()
        .ok_or_else(|| Error::Shape("This device has no vault key.".into()))?;
    let name = name_with(vault, key, bytes);
    let chunks: Vec<&[u8]> = if bytes.is_empty() {
        vec![&[]]
    } else {
        bytes.chunks(PART).collect()
    };
    if chunks.len() as u64 > MAX_PARTS {
        return Err(Error::Shape(
            "That file is too large to sync (4 GB at most).".into(),
        ));
    }
    let doc = part_doc(&name, chunks.len() as u64);
    let parts = chunks
        .iter()
        .enumerate()
        .map(|(index, chunk)| envelope::seal(vault, &doc, index as u64 + 1, device, key, chunk))
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok((name, parts))
}

/// Open a file from all its parts, checking each and that the whole matches its name.
pub fn open_blob(
    name: &str,
    parts: &[Vec<u8>],
    vault: &VaultId,
    devices: &Devices,
    keys: &Keyring,
) -> Result<Vec<u8>> {
    let bad = |why: &str| Error::Shape(format!("The attachment didn't check out: {why}."));
    let mut out = Vec::new();
    for (index, bytes) in parts.iter().enumerate() {
        let opened = envelope::open(bytes, vault, devices, keys)?;
        let (named, total) = parse_part_doc(&opened.header.doc).ok_or_else(|| bad("not a part"))?;
        if named != name || total != parts.len() as u64 || opened.header.seq != index as u64 + 1 {
            return Err(bad("a part is missing or out of place"));
        }
        out.extend_from_slice(&opened.payload);
    }
    if parts.is_empty() || !keys.all().any(|key| name_with(vault, key, &out) == name) {
        return Err(bad("its contents don't match its name"));
    }
    Ok(out)
}
