//! Turning a replica's new changes into envelopes, and envelopes back into changes.
//!
//! The relay (E4) and nearby devices (E7) only move envelopes; this is the
//! part both share. [`Outbox`] remembers what this device has sent, so each
//! send carries only what's new, numbered with no gaps.

use std::collections::BTreeMap;

use serde_json::{json, Value};

use crate::envelope::{
    self, Arrival, DeviceId, DeviceKey, Devices, Keyring, Sequences, VaultId, VaultKey,
};
use crate::keys::KeyBox;
use crate::{Error, Replica, Result};

/// What this device has sent: the heads of each document at the last send,
/// and the last sequence number used per document.
#[derive(Default, Clone, Debug, PartialEq)]
pub struct Outbox {
    heads: BTreeMap<String, Vec<String>>,
    seq: BTreeMap<String, u64>,
}

impl Outbox {
    /// An outbox for a device whose documents others already have whole: the
    /// first device after it uploads them as a snapshot, or a device that just
    /// joined from one. Only changes after this point are sent as envelopes.
    pub fn from_snapshot(replica: &mut Replica) -> Outbox {
        Outbox {
            heads: replica.heads(),
            seq: BTreeMap::new(),
        }
    }

    /// Seal everything this device changed since the last send, one envelope
    /// per document. Remember the outbox after the envelopes are stored safely
    /// (queued on disk or accepted by the relay); sending again before then
    /// repeats them, which is harmless.
    pub fn seal(
        &mut self,
        replica: &mut Replica,
        vault: &VaultId,
        device: &DeviceKey,
        keys: &Keyring,
    ) -> Result<Vec<Vec<u8>>> {
        let key = keys
            .current()
            .ok_or_else(|| Error::Shape("This device has no vault key.".into()))?;
        let mut out = Vec::new();
        for (doc, payload) in replica.local_changes(&self.heads)? {
            let seq = self.seq.get(&doc).copied().unwrap_or(0) + 1;
            out.push(envelope::seal(vault, &doc, seq, device, key, &payload)?);
            self.seq.insert(doc, seq);
        }
        self.heads = replica.heads();
        Ok(out)
    }

    /// The last number sealed for each document.
    pub fn seqs(&self) -> &BTreeMap<String, u64> {
        &self.seq
    }

    pub fn to_json(&self) -> Value {
        json!({ "heads": self.heads, "seq": self.seq })
    }

    pub fn from_json(value: &Value) -> Outbox {
        Outbox {
            heads: serde_json::from_value(value["heads"].clone()).unwrap_or_default(),
            seq: serde_json::from_value(value["seq"].clone()).unwrap_or_default(),
        }
    }
}

/// What came of a batch of incoming envelopes.
#[derive(Default, Debug)]
pub struct Received {
    /// Envelopes merged.
    pub merged: usize,
    /// Already seen, skipped.
    pub repeats: usize,
    /// Some envelopes before these never arrived (device, document, which numbers).
    pub gaps: Vec<(envelope::DeviceId, String, std::ops::Range<u64>)>,
    /// Refused, with why. Nothing from these reached the documents.
    pub refused: Vec<Error>,
    /// Pages written on two devices at once (E9); see [`keep_conflicts`].
    pub conflicts: Vec<crate::PageConflict>,
}

/// Check, open and merge incoming envelopes. A bad envelope is refused on its
/// own and never stops the rest.
pub fn receive(
    replica: &mut Replica,
    envelopes: &[Vec<u8>],
    vault: &VaultId,
    devices: &Devices,
    keys: &Keyring,
    seen: &mut Sequences,
) -> Received {
    let mut out = Received::default();
    for bytes in envelopes {
        let opened = match envelope::open(bytes, vault, devices, keys) {
            Ok(opened) => opened,
            Err(error) => {
                out.refused.push(error.into());
                continue;
            }
        };
        let header = &opened.header;
        match seen.arrive(header) {
            Arrival::Repeat => {
                out.repeats += 1;
                continue;
            }
            Arrival::Gap { missing } => out.gaps.push((header.device, header.doc.clone(), missing)),
            Arrival::Next => {}
        }
        // Automerge holds a change whose earlier changes haven't arrived until they do.
        match replica.receive(&header.doc, &header.device, &opened.payload) {
            Ok(()) => out.merged += 1,
            Err(error) => out.refused.push(error),
        }
    }
    out.conflicts = replica.take_conflicts();
    out
}

/// Keep both sides of each page conflict in the page's history, marked
/// `conflict: "mine"` and `"theirs"`, so the side-by-side view can show them.
/// Only conflicts this device is to keep ([`crate::PageConflict::is_mine_to_keep`])
/// are written; commit the store afterwards. `mine_at` and `theirs_at` are
/// two different ISO times (now, and a millisecond later), since a version
/// is known by when and by whom. Returns how many pages got a pair.
pub fn keep_conflicts(
    store: &mut Value,
    conflicts: &[crate::PageConflict],
    me: &[u8],
    author: &str,
    mine_at: &str,
    theirs_at: &str,
) -> usize {
    let mut kept = 0;
    for conflict in conflicts
        .iter()
        .filter(|conflict| conflict.is_mine_to_keep(me))
    {
        let Some(workspaces) = store["workspaces"].as_object() else {
            return kept;
        };
        let found = workspaces.iter().find_map(|(slug, workspace)| {
            let title = workspace["pages"][&conflict.page]["title"].as_str()?;
            Some((slug.clone(), title.to_string()))
        });
        let Some((slug, title)) = found else { continue };
        if !store["pageVersions"].is_object() {
            store["pageVersions"] = json!({});
        }
        if !store["pageVersions"][&slug].is_object() {
            store["pageVersions"][&slug] = json!({});
        }
        let versions = &mut store["pageVersions"][&slug][&conflict.page];
        if !versions.is_array() {
            *versions = json!([]);
        }
        let list = versions.as_array_mut().expect("just made an array");
        list.push(json!({ "title": title, "body": conflict.mine, "authorId": author, "savedAt": mine_at, "conflict": "mine" }));
        list.push(json!({ "title": title, "body": conflict.theirs, "authorId": author, "savedAt": theirs_at, "conflict": "theirs" }));
        kept += 1;
    }
    kept
}

/// What snapshot envelopes are called: `snapshot/` and the document's name.
pub const SNAPSHOT_PREFIX: &str = "snapshot/";

/// E11: a whole document sealed as one envelope, so the relay can drop the
/// envelopes it holds and a new device can start from one download. Its
/// number is the time in seconds, which only orders snapshots of one document.
///
/// A snapshot holds every device's changes, not just the sealer's: other
/// devices take it on the word of a trusted device.
pub fn seal_snapshot(
    replica: &mut Replica,
    doc: &str,
    vault: &VaultId,
    device: &DeviceKey,
    keys: &Keyring,
) -> Result<Vec<u8>> {
    let key = keys
        .current()
        .ok_or_else(|| Error::Shape("This device has no vault key.".into()))?;
    let bytes = replica.save_doc(doc)?;
    let at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(1, |time| time.as_secs().max(1));
    Ok(envelope::seal(
        vault,
        &format!("{SNAPSHOT_PREFIX}{doc}"),
        at,
        device,
        key,
        &bytes,
    )?)
}

/// Check, open and merge a snapshot. Returns the document it was for.
pub fn open_snapshot(
    replica: &mut Replica,
    bytes: &[u8],
    vault: &VaultId,
    devices: &Devices,
    keys: &Keyring,
) -> Result<String> {
    let opened = envelope::open(bytes, vault, devices, keys)?;
    let doc = opened
        .header
        .doc
        .strip_prefix(SNAPSHOT_PREFIX)
        .ok_or_else(|| Error::Shape("That envelope isn't a snapshot.".into()))?
        .to_string();
    replica.merge_doc(&doc, &opened.payload)?;
    Ok(doc)
}

/// Removing a device (a lost laptop): a fresh vault key, sealed for every
/// device that stays and for the recovery phrase, so the removed device can't
/// read anything written after.
///
/// Prepared first, applied only once the relay has accepted the revoke with
/// this epoch: the relay takes one revoke per epoch, so two devices removing
/// at the same moment can't make two different keys for the same epoch.
pub struct Rotation {
    pub device: DeviceId,
    pub key: VaultKey,
    /// Every epoch's key, sealed for each device that stays.
    pub boxes: Vec<(DeviceId, Vec<u8>)>,
    /// The same, sealed for the recovery phrase, if the vault has one.
    pub recovery: Option<Vec<u8>>,
    at: i64,
}

impl Rotation {
    /// Prepare removing `device`, as of `at` (seconds since 1970).
    pub fn prepare(
        replica: &Replica,
        keys: &Keyring,
        device: &DeviceId,
        at: i64,
    ) -> Result<Rotation> {
        let entries = replica.devices();
        let target = entries
            .iter()
            .find(|entry| entry.key.device == *device)
            .ok_or_else(|| Error::Shape("That device isn't in the vault.".into()))?;
        if target.revoked.is_some() {
            return Err(Error::Shape("That device was already removed.".into()));
        }
        let current = keys
            .current()
            .ok_or_else(|| Error::Shape("This device has no vault key.".into()))?
            .epoch();
        let key = VaultKey::generate(current + 1);
        let mut all = keys.clone();
        all.add(key.clone());
        let mut boxes = Vec::new();
        for entry in entries
            .iter()
            .filter(|entry| entry.revoked.is_none() && entry.key.device != *device)
        {
            boxes.push((
                entry.key.device,
                KeyBox::for_device(&all, &entry.key)
                    .map_err(|error| Error::Shape(error.to_string()))?,
            ));
        }
        let recovery = replica
            .recovery()
            .map(|lock| KeyBox::for_phrase(&all, &lock))
            .transpose()
            .map_err(|error| Error::Shape(error.to_string()))?;
        Ok(Rotation {
            device: *device,
            key,
            boxes,
            recovery,
            at,
        })
    }

    pub fn epoch(&self) -> u32 {
        self.key.epoch()
    }

    /// Once the relay accepted it: mark the device removed and start sealing with the new key.
    pub fn apply(self, replica: &mut Replica, keys: &mut Keyring) -> Result<()> {
        replica.mark_revoked(&self.device, self.key.epoch(), self.at)?;
        keys.add(self.key);
        Ok(())
    }
}
