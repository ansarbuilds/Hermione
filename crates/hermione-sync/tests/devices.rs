//! Removing a lost device: the device list, the new key, and what still opens.

use std::path::Path;

use hermione_sync::envelope::{
    self, DeviceKey, Devices, EnvelopeError, Keyring, Sequences, VaultKey,
};
use hermione_sync::exchange::{self, Outbox, Rotation};
use hermione_sync::keys::{BoxKey, KeyBox, RecoveryPhrase, SignedBoxKey};
use hermione_sync::Replica;
use serde_json::{json, Value};

const NOW: i64 = 1_800_000_000;
const ISSUE: &str = "018f8000-0000-4000-8000-000000000001";

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/core/fixtures/upgrade/v3/workspace.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

struct Device {
    key: DeviceKey,
    box_key: BoxKey,
    replica: Replica,
    outbox: Outbox,
    keys: Keyring,
    seen: Sequences,
}

impl Device {
    fn signed(&self) -> SignedBoxKey {
        SignedBoxKey::new(&self.key, &self.box_key)
    }

    fn send(&mut self, vault: &envelope::VaultId) -> Vec<Vec<u8>> {
        self.outbox
            .seal(&mut self.replica, vault, &self.key, &self.keys)
            .unwrap()
    }

    fn take(&mut self, vault: &envelope::VaultId, envelopes: &[Vec<u8>]) -> exchange::Received {
        let trusted = self.replica.trusted();
        exchange::receive(
            &mut self.replica,
            envelopes,
            vault,
            &trusted,
            &self.keys,
            &mut self.seen,
        )
    }
}

/// A vault with three devices and a recovery phrase, everyone holding epoch 1.
fn three_devices() -> (
    envelope::VaultId,
    Device,
    Device,
    Device,
    RecoveryPhrase,
    Value,
) {
    let store = fixture();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    let phrase = RecoveryPhrase::generate();
    let make = |replica: Replica, key: DeviceKey, box_key: BoxKey| Device {
        key,
        box_key,
        replica,
        outbox: Outbox::default(),
        keys: keys.clone(),
        seen: Sequences::default(),
    };

    let key_a = DeviceKey::generate();
    let mut a = make(
        Replica::import(&key_a.id(), &store).unwrap(),
        key_a,
        BoxKey::generate(),
    );
    let (key_b, key_c) = (DeviceKey::generate(), DeviceKey::generate());
    let (box_b, box_c) = (BoxKey::generate(), BoxKey::generate());
    a.replica
        .add_device(&a.signed(), "Test MacBook", NOW)
        .unwrap();
    a.replica
        .add_device(&SignedBoxKey::new(&key_b, &box_b), "Test iPad", NOW + 1)
        .unwrap();
    a.replica
        .add_device(&SignedBoxKey::new(&key_c, &box_c), "Old laptop", NOW + 2)
        .unwrap();
    a.replica.set_recovery(&phrase.lock()).unwrap();
    a.outbox = Outbox::from_snapshot(&mut a.replica);

    let saved = a.replica.save();
    let mut b = make(Replica::load(&key_b.id(), &saved).unwrap(), key_b, box_b);
    let mut c = make(Replica::load(&key_c.id(), &saved).unwrap(), key_c, box_c);
    b.outbox = Outbox::from_snapshot(&mut b.replica);
    c.outbox = Outbox::from_snapshot(&mut c.replica);
    (vault, a, b, c, phrase, store)
}

fn edit(device: &mut Device, store: &Value, summary: &str) {
    let mut next = device.replica.projection(store);
    next["workspaces"]["hermione"]["issues"][ISSUE]["summary"] = json!(summary);
    device.replica.commit(&next).unwrap();
}

#[test]
fn the_device_list_lives_in_the_vault_and_stays_out_of_the_file() {
    let (_vault, mut a, b, _c, phrase, store) = three_devices();
    let names: Vec<String> = b
        .replica
        .devices()
        .iter()
        .map(|entry| entry.name.clone())
        .collect();
    assert_eq!(names, ["Test MacBook", "Test iPad", "Old laptop"]);
    assert_eq!(b.replica.recovery(), Some(phrase.lock()));
    assert!(b.replica.trusted().contains(&a.key.id()));

    // Saving the workspace file again keeps the list, and the file never shows it.
    edit(&mut a, &store, "Still here");
    assert_eq!(a.replica.devices().len(), 3);
    let file = a.replica.projection(&store);
    assert!(file.get("devices").is_none() && file.get("recovery").is_none());
    assert!(!file.to_string().contains("Old laptop"));
}

#[test]
fn removing_a_device_rotates_the_key_for_everyone_else() {
    let (vault, mut a, mut b, mut c, phrase, store) = three_devices();

    // The old laptop wrote something before it was lost.
    edit(&mut c, &store, "Written on the old laptop");
    let before = c.send(&vault);

    let rotation = Rotation::prepare(&a.replica, &a.keys, &c.key.id(), NOW + 100).unwrap();
    assert_eq!(rotation.epoch(), 2);
    let sealed_for: Vec<_> = rotation.boxes.iter().map(|(device, _)| *device).collect();
    assert_eq!(
        sealed_for,
        [a.key.id(), b.key.id()],
        "everyone but the old laptop"
    );
    let for_b = rotation.boxes[1].1.clone();
    let for_phrase = rotation.recovery.clone().expect("the vault has a phrase");
    rotation.apply(&mut a.replica, &mut a.keys).unwrap();

    // The iPad picks up its key box, then A's changes (sealed with the new key).
    b.keys = KeyBox::open_for_device(&for_b, &b.key, &b.box_key).unwrap();
    assert_eq!(b.keys.current().unwrap().epoch(), 2);
    edit(&mut a, &store, "After the laptop was removed");
    let after = a.send(&vault);
    let got = b.take(&vault, &after);
    assert_eq!((got.merged, got.refused.len()), (after.len(), 0));
    let removed = b
        .replica
        .devices()
        .into_iter()
        .find(|entry| entry.key.device == c.key.id())
        .unwrap();
    assert_eq!(removed.revoked.map(|revoked| revoked.epoch), Some(2));
    assert!(!b.replica.trusted().contains(&c.key.id()));

    // The old laptop can't read anything after.
    let got = c.take(&vault, &after);
    assert!(
        got.refused
            .iter()
            .all(|error| error.to_string().contains("key 2")),
        "{:?}",
        got.refused
    );
    assert_eq!(got.merged, 0);

    // What it wrote before still lands; anything it claims under the new key doesn't.
    assert_eq!(b.take(&vault, &before).merged, 1);
    let forged = envelope::seal(&vault, "vault", 99, &c.key, &VaultKey::generate(2), b"x").unwrap();
    assert_eq!(
        envelope::open(&forged, &vault, &b.replica.trusted(), &b.keys).unwrap_err(),
        EnvelopeError::UnknownDevice
    );

    // The phrase opens both keys, so a recovered device reads old and new.
    let recovered = KeyBox::open_for_phrase(&for_phrase, &phrase).unwrap();
    assert_eq!(
        recovered.all().map(|key| key.epoch()).collect::<Vec<_>>(),
        [1, 2]
    );
}

#[test]
fn a_device_is_removed_once() {
    let (_vault, mut a, _b, c, _phrase, _store) = three_devices();
    Rotation::prepare(&a.replica, &a.keys, &c.key.id(), NOW)
        .unwrap()
        .apply(&mut a.replica, &mut a.keys)
        .unwrap();
    assert!(
        Rotation::prepare(&a.replica, &a.keys, &c.key.id(), NOW).is_err(),
        "already removed"
    );
    assert!(
        Rotation::prepare(&a.replica, &a.keys, &DeviceKey::generate().id(), NOW).is_err(),
        "never in the vault"
    );
    // Adding it back doesn't undo the removal.
    a.replica
        .add_device(&c.signed(), "Old laptop", NOW)
        .unwrap();
    assert!(!a.replica.trusted().contains(&c.key.id()));
}

#[test]
fn two_removals_of_one_device_keep_the_earlier_epoch() {
    let device = DeviceKey::generate().id();
    let mut devices = Devices::default();
    devices.add(device);
    devices.revoke_from(device, 3);
    devices.revoke_from(device, 2);
    assert!(
        devices.accepts(&device, 1) && !devices.accepts(&device, 2) && !devices.accepts(&device, 3)
    );
    devices.add(device);
    assert!(!devices.contains(&device), "adding doesn't bring it back");
}
