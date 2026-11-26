//! The vault's device list, kept in the vault document (decision 004, section 4).
//!
//! The relay has a device list too, to decide who may upload; this one is
//! the list devices trust, because every entry is a signed, sealed change
//! from a device already in it. It holds each device's name, its signed box
//! key (so others can seal new keys for it) and, once revoked, the key epoch
//! that started then. It also holds the recovery phrase's lock, so any device
//! can reseal the keys for the phrase after a revoke.

use serde_json::{json, Map, Value};

use crate::envelope::{DeviceId, Devices};
use crate::keys::{RecoveryLock, SignedBoxKey};
use crate::pairing::{hex, unhex};
use crate::{reconcile, schema, Error, Replica, Result};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeviceEntry {
    pub key: SignedBoxKey,
    /// "Priya's MacBook", as the device named itself when it joined.
    pub name: String,
    /// Seconds since 1970.
    pub added_at: i64,
    pub revoked: Option<Revoked>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Revoked {
    pub at: i64,
    /// The key epoch that started with the revoke; the device never had it.
    pub epoch: u32,
}

fn entry(id: &str, value: &Value) -> Option<DeviceEntry> {
    let key = SignedBoxKey {
        device: unhex(id)?,
        box_key: unhex(value["boxKey"].as_str()?)?,
        signature: unhex(value["boxSignature"].as_str()?)?,
    };
    // An entry whose box key isn't signed by its device is ignored, whoever wrote it.
    key.verify().ok()?;
    let revoked = match (value["revokedAt"].as_i64(), value["revokedEpoch"].as_u64()) {
        (Some(at), Some(epoch)) => Some(Revoked {
            at,
            epoch: u32::try_from(epoch).ok()?,
        }),
        _ => None,
    };
    Some(DeviceEntry {
        key,
        name: value["name"].as_str().unwrap_or("").to_string(),
        added_at: value["addedAt"].as_i64().unwrap_or(0),
        revoked,
    })
}

impl Replica {
    fn device_map(&self) -> Map<String, Value> {
        let vault = reconcile::to_json(
            &self.vault,
            &automerge::ROOT,
            schema::Doc::Vault,
            &mut Vec::new(),
        );
        vault
            .get("devices")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default()
    }

    fn write_devices(&mut self, devices: Map<String, Value>) -> Result<()> {
        reconcile::field(
            &mut self.vault,
            "devices",
            &Value::Object(devices),
            schema::Doc::Vault,
        )?;
        Ok(())
    }

    /// Every device the vault has had, oldest first.
    pub fn devices(&self) -> Vec<DeviceEntry> {
        let mut out: Vec<DeviceEntry> = self
            .device_map()
            .iter()
            .filter_map(|(id, value)| entry(id, value))
            .collect();
        out.sort_by_key(|entry| (entry.added_at, entry.key.device));
        out
    }

    /// The list to open envelopes with: current devices, and revoked ones up to their revoke.
    pub fn trusted(&self) -> Devices {
        let mut devices = Devices::default();
        for entry in self.devices() {
            match entry.revoked {
                Some(revoked) => devices.revoke_from(entry.key.device, revoked.epoch),
                None => devices.add(entry.key.device),
            }
        }
        devices
    }

    /// Add a device that paired (or the first one). Adding one already there changes nothing.
    pub fn add_device(&mut self, key: &SignedBoxKey, name: &str, at: i64) -> Result<()> {
        key.verify()
            .map_err(|error| Error::Shape(error.to_string()))?;
        let mut devices = self.device_map();
        let id = hex(&key.device);
        if devices.contains_key(&id) {
            return Ok(());
        }
        devices.insert(
            id,
            json!({ "name": name, "addedAt": at, "boxKey": hex(&key.box_key), "boxSignature": hex(&key.signature) }),
        );
        self.write_devices(devices)
    }

    /// Mark a device revoked as of key epoch `epoch`.
    pub fn mark_revoked(&mut self, device: &DeviceId, epoch: u32, at: i64) -> Result<()> {
        let mut devices = self.device_map();
        let value = devices
            .get_mut(&hex(device))
            .and_then(Value::as_object_mut)
            .ok_or_else(|| Error::Shape("That device isn't in the vault.".into()))?;
        if value.contains_key("revokedEpoch") {
            return Err(Error::Shape("That device was already removed.".into()));
        }
        value.insert("revokedAt".into(), json!(at));
        value.insert("revokedEpoch".into(), json!(epoch));
        self.write_devices(devices)
    }

    pub fn set_recovery(&mut self, lock: &RecoveryLock) -> Result<()> {
        let value = json!({ "boxKey": hex(&lock.box_key), "lookup": hex(&lock.lookup), "access": hex(&lock.access) });
        reconcile::field(&mut self.vault, "recovery", &value, schema::Doc::Vault)?;
        Ok(())
    }

    /// The recovery phrase's lock, if the vault has a phrase.
    pub fn recovery(&self) -> Option<RecoveryLock> {
        let vault = reconcile::to_json(
            &self.vault,
            &automerge::ROOT,
            schema::Doc::Vault,
            &mut Vec::new(),
        );
        let lock = vault.get("recovery")?;
        Some(RecoveryLock {
            box_key: unhex(lock["boxKey"].as_str()?)?,
            lookup: unhex(lock["lookup"].as_str()?)?,
            access: unhex(lock["access"].as_str()?)?,
        })
    }
}
