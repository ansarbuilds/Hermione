//! Changes sealed on one device, carried as bytes, opened and merged on another.

use std::path::Path;

use hermione_sync::envelope::{
    self, DeviceKey, Devices, EnvelopeError, Keyring, Sequences, VaultKey,
};
use hermione_sync::exchange::{self, Outbox};
use hermione_sync::{Error, Replica};
use serde_json::{json, Value};

const ISSUE: &str = "018f8000-0000-4000-8000-000000000001";

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/core/fixtures/upgrade/v3/workspace.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

struct Device {
    key: DeviceKey,
    replica: Replica,
    outbox: Outbox,
    seen: Sequences,
}

struct Vault {
    id: envelope::VaultId,
    keys: Keyring,
    devices: Devices,
}

/// A vault with two paired devices; the first imported the fixture, the second joined from its documents.
fn setup() -> (Vault, Device, Device, Value) {
    let store = fixture();
    let (key_a, key_b) = (DeviceKey::generate(), DeviceKey::generate());
    let mut a = Replica::import(&key_a.id(), &store).unwrap();
    let b = Replica::load(&key_b.id(), &a.save()).unwrap();
    let mut devices = Devices::default();
    devices.add(key_a.id());
    devices.add(key_b.id());
    // The import travels as the snapshot B joined from, not as envelopes.
    let outbox = Outbox::from_snapshot(&mut a);
    let vault = Vault {
        id: envelope::new_vault_id(),
        keys: Keyring::new(VaultKey::generate(1)),
        devices,
    };
    let a = Device {
        key: key_a,
        replica: a,
        outbox,
        seen: Sequences::default(),
    };
    let mut b = b;
    let b = Device {
        key: key_b,
        outbox: Outbox::from_snapshot(&mut b),
        replica: b,
        seen: Sequences::default(),
    };
    (vault, a, b, store)
}

fn edit(device: &mut Device, store: &Value, change: impl FnOnce(&mut Value)) -> Value {
    let mut next = device.replica.projection(store);
    change(&mut next["workspaces"]["hermione"]["issues"][ISSUE]);
    device.replica.commit(&next).unwrap();
    next
}

fn send(from: &mut Device, vault: &Vault) -> Vec<Vec<u8>> {
    from.outbox
        .seal(&mut from.replica, &vault.id, &from.key, &vault.keys)
        .unwrap()
}

fn deliver(to: &mut Device, vault: &Vault, envelopes: &[Vec<u8>]) -> exchange::Received {
    exchange::receive(
        &mut to.replica,
        envelopes,
        &vault.id,
        &vault.devices,
        &vault.keys,
        &mut to.seen,
    )
}

#[test]
fn a_change_travels_sealed_and_merges() {
    let (vault, mut a, mut b, store) = setup();
    edit(&mut a, &store, |issue| {
        issue["summary"] = json!("Sealed and sent")
    });
    let envelopes = send(&mut a, &vault);
    assert_eq!(envelopes.len(), 1, "one document changed");
    assert!(
        !envelopes[0].windows(15).any(|w| w == b"Sealed and sent"),
        "the relay can't read it"
    );

    let got = deliver(&mut b, &vault, &envelopes);
    assert_eq!((got.merged, got.repeats, got.refused.len()), (1, 0, 0));
    assert_eq!(
        b.replica.projection(&store)["workspaces"]["hermione"]["issues"][ISSUE]["summary"],
        "Sealed and sent"
    );

    // Nothing new: nothing to send. Both ways at once converge.
    assert!(send(&mut a, &vault).is_empty());
    edit(&mut a, &store, |issue| issue["priority"] = json!("low"));
    edit(&mut b, &store, |issue| issue["storyPoints"] = json!(2));
    let (from_a, from_b) = (send(&mut a, &vault), send(&mut b, &vault));
    deliver(&mut b, &vault, &from_a);
    deliver(&mut a, &vault, &from_b);
    assert_eq!(a.replica.projection(&store), b.replica.projection(&store));
}

#[test]
fn the_relay_checks_signatures_without_keys() {
    let (vault, mut a, _b, store) = setup();
    edit(&mut a, &store, |issue| issue["summary"] = json!("x"));
    let envelope = send(&mut a, &vault).remove(0);
    let header = envelope::verify(&envelope, &vault.id, &vault.devices).unwrap();
    assert_eq!(
        (header.seq, header.epoch, header.device),
        (1, 1, a.key.id())
    );
    assert_eq!(header.doc, "project/018f1000-0000-4000-8000-000000000001");
}

#[test]
fn any_changed_byte_is_refused() {
    let (vault, mut a, mut b, store) = setup();
    edit(&mut a, &store, |issue| {
        issue["summary"] = json!("Tamper with me")
    });
    let envelope = send(&mut a, &vault).remove(0);
    for at in (0..envelope.len()).step_by(7) {
        let mut bad = envelope.clone();
        bad[at] ^= 0x01;
        let got = deliver(&mut b, &vault, &[bad]);
        assert_eq!((got.merged, got.refused.len()), (0, 1), "byte {at}");
    }
    assert_eq!(
        deliver(&mut b, &vault, &[envelope[..envelope.len() - 1].to_vec()])
            .refused
            .len(),
        1,
        "cut short"
    );
    assert_eq!(
        deliver(&mut b, &vault, &[envelope]).merged,
        1,
        "the untouched one still opens"
    );
}

#[test]
fn wrong_vault_unknown_device_old_key_and_revoked_device_are_refused() {
    let (vault, mut a, mut b, store) = setup();
    edit(&mut a, &store, |issue| issue["summary"] = json!("x"));
    let envelope = send(&mut a, &vault).remove(0);
    let refused = |result: Result<envelope::Opened, EnvelopeError>| result.unwrap_err();

    assert_eq!(
        refused(envelope::open(
            &envelope,
            &[9; 16],
            &vault.devices,
            &vault.keys
        )),
        EnvelopeError::WrongVault
    );
    assert_eq!(
        refused(envelope::open(
            &envelope,
            &vault.id,
            &Devices::default(),
            &vault.keys
        )),
        EnvelopeError::UnknownDevice
    );
    assert_eq!(
        refused(envelope::open(
            &envelope,
            &vault.id,
            &vault.devices,
            &Keyring::new(VaultKey::generate(2))
        )),
        EnvelopeError::UnknownEpoch(1)
    );
    // Same epoch number, different key: the signature checks, the contents don't open.
    assert_eq!(
        refused(envelope::open(
            &envelope,
            &vault.id,
            &vault.devices,
            &Keyring::new(VaultKey::generate(1))
        )),
        EnvelopeError::CantOpen
    );

    // A stranger re-signing with their own key isn't in the device list.
    let stranger = DeviceKey::generate();
    let forged = envelope::seal(
        &vault.id,
        "vault",
        1,
        &stranger,
        vault.keys.current().unwrap(),
        b"",
    )
    .unwrap();
    assert_eq!(
        refused(envelope::open(
            &forged,
            &vault.id,
            &vault.devices,
            &vault.keys
        )),
        EnvelopeError::UnknownDevice
    );

    // After A is revoked, B takes nothing more from it.
    let mut devices = vault.devices.clone();
    devices.revoke(&a.key.id());
    let got = exchange::receive(
        &mut b.replica,
        &[envelope],
        &vault.id,
        &devices,
        &vault.keys,
        &mut b.seen,
    );
    assert!(matches!(
        got.refused[..],
        [Error::Envelope(EnvelopeError::UnknownDevice)]
    ));
}

#[test]
fn a_device_cant_pass_off_changes_as_anothers() {
    let (vault, mut a, mut b, store) = setup();
    edit(&mut a, &store, |issue| {
        issue["summary"] = json!("Made on A")
    });
    let payload = a
        .replica
        .local_changes(&b.replica.heads())
        .unwrap()
        .remove(0);
    // B wraps A's change in its own signed envelope and hands it to a third copy.
    let mut c = Device {
        key: DeviceKey::generate(),
        replica: Replica::load(&[3; 32], &b.replica.save()).unwrap(),
        outbox: Outbox::default(),
        seen: Sequences::default(),
    };
    c.outbox = Outbox::from_snapshot(&mut c.replica);
    let forged = envelope::seal(
        &vault.id,
        &payload.0,
        1,
        &b.key,
        vault.keys.current().unwrap(),
        &payload.1,
    )
    .unwrap();
    let got = deliver(&mut c, &vault, &[forged]);
    assert!(matches!(
        got.refused[..],
        [Error::Envelope(EnvelopeError::BadSignature)]
    ));
}

#[test]
fn repeats_are_skipped_and_gaps_are_reported() {
    let (vault, mut a, mut b, store) = setup();
    let mut sent = Vec::new();
    for title in ["one", "two", "three"] {
        edit(&mut a, &store, |issue| issue["summary"] = json!(title));
        sent.push(send(&mut a, &vault).remove(0));
    }
    let got = deliver(&mut b, &vault, &[sent[0].clone(), sent[0].clone()]);
    assert_eq!((got.merged, got.repeats), (1, 1));

    // Number 2 is held back; 3 still merges once 2 arrives.
    let got = deliver(&mut b, &vault, &[sent[2].clone()]);
    assert_eq!(got.gaps.len(), 1);
    assert_eq!(got.gaps[0].2, 2..3);
    deliver(&mut b, &vault, &[sent[1].clone()]);
    assert_eq!(
        b.replica.projection(&store)["workspaces"]["hermione"]["issues"][ISSUE]["summary"],
        "three"
    );
}

#[test]
fn sizes_are_padded_and_the_outbox_survives_a_restart() {
    let (vault, mut a, _b, store) = setup();
    edit(&mut a, &store, |issue| issue["priority"] = json!("low"));
    let small = send(&mut a, &vault).remove(0);
    edit(&mut a, &store, |issue| {
        issue["summary"] = json!("A somewhat longer summary than before")
    });
    let longer = send(&mut a, &vault).remove(0);
    assert_eq!(small.len(), longer.len(), "both round up to the same size");

    let saved = a.outbox.to_json();
    assert_eq!(Outbox::from_json(&saved), a.outbox);
    let next = envelope::verify(
        &{
            edit(&mut a, &store, |issue| issue["priority"] = json!("high"));
            Outbox::from_json(&saved)
                .seal(&mut a.replica, &vault.id, &a.key, &vault.keys)
                .unwrap()
                .remove(0)
        },
        &vault.id,
        &vault.devices,
    )
    .unwrap();
    assert_eq!(next.seq, 3, "numbering carries on from where it was");
}

#[test]
fn a_newer_format_asks_for_an_update() {
    let (vault, mut a, _b, store) = setup();
    edit(&mut a, &store, |issue| issue["summary"] = json!("x"));
    let mut envelope = send(&mut a, &vault).remove(0);
    envelope[4] = 2;
    assert_eq!(
        envelope::verify(&envelope, &vault.id, &vault.devices).unwrap_err(),
        EnvelopeError::NewerFormat(2)
    );
}
