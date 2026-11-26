//! Turning a replica's new changes into envelopes, and envelopes back into changes.
//!
//! The relay (E4) and nearby devices (E7) only move envelopes; this is the
//! part both share. [`Outbox`] remembers what this device has sent, so each
//! send carries only what's new, numbered with no gaps.

use std::collections::BTreeMap;

use serde_json::{json, Value};

use crate::envelope::{self, Arrival, DeviceKey, Devices, Keyring, Sequences, VaultId};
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
    out
}
