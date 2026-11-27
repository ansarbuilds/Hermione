//! E9: a page written on two devices at once keeps both sides for the
//! side-by-side view, once, and edits one after another are no conflict.

use std::path::Path;

use hermione_sync::envelope::{self, DeviceKey, Devices, Keyring, Sequences, VaultId, VaultKey};
use hermione_sync::exchange::{self, Outbox, Received};
use hermione_sync::Replica;
use serde_json::Value;

const PAGE: &str = "018f7000-0000-4000-8000-000000000001";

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

struct World {
    store: Value,
    vault: VaultId,
    keys: Keyring,
    devices: Devices,
}

impl World {
    fn edit_body(&self, device: &mut Device, page: &str, edit: impl Fn(&str) -> String) {
        let mut next = device.replica.projection(&self.store);
        let body = &mut next["workspaces"]["hermione"]["pages"][page]["body"];
        *body = Value::String(edit(body.as_str().unwrap()));
        device.replica.commit(&next).unwrap();
    }

    fn send(&self, from: &mut Device, to: &mut Device) -> Received {
        let sent = from
            .outbox
            .seal(&mut from.replica, &self.vault, &from.key, &self.keys)
            .unwrap();
        let got = exchange::receive(
            &mut to.replica,
            &sent,
            &self.vault,
            &self.devices,
            &self.keys,
            &mut to.seen,
        );
        assert!(got.refused.is_empty(), "{:?}", got.refused);
        got
    }

    fn body(&self, device: &Device, page: &str) -> String {
        device.replica.projection(&self.store)["workspaces"]["hermione"]["pages"][page]["body"]
            .as_str()
            .unwrap()
            .to_string()
    }

    fn conflict_versions(&self, device: &Device) -> Vec<Value> {
        device.replica.projection(&self.store)["pageVersions"]["hermione"][PAGE]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter(|version| version.get("conflict").is_some())
            .collect()
    }
}

fn two() -> (World, Device, Device) {
    let store = fixture();
    let keys_ab = [DeviceKey::generate(), DeviceKey::generate()];
    let mut devices = Devices::default();
    for key in &keys_ab {
        devices.add(key.id());
    }
    let saved = Replica::import(&keys_ab[0].id(), &store).unwrap().save();
    let mut made = keys_ab.into_iter().map(|key| {
        let mut replica = Replica::load(&key.id(), &saved).unwrap();
        Device {
            outbox: Outbox::from_snapshot(&mut replica),
            replica,
            key,
            seen: Sequences::default(),
        }
    });
    let (a, b) = (made.next().unwrap(), made.next().unwrap());
    let world = World {
        store,
        vault: envelope::new_vault_id(),
        keys: Keyring::new(VaultKey::generate(1)),
        devices,
    };
    (world, a, b)
}

#[test]
fn both_sides_of_a_page_written_at_once_are_kept_once() {
    let (world, mut a, mut b) = two();
    world.edit_body(&mut a, PAGE, |body| {
        format!("Written on the Mac.\n\n{body}")
    });
    world.edit_body(&mut b, PAGE, |body| {
        format!("{body}\n\nWritten on the iPad.")
    });
    let mac_text = world.body(&a, PAGE);
    let ipad_text = world.body(&b, PAGE);

    let at_b = world.send(&mut a, &mut b);
    let at_a = world.send(&mut b, &mut a);
    // Both find it, from their own side.
    assert_eq!(at_a.conflicts.len(), 1);
    assert_eq!(at_b.conflicts.len(), 1);
    assert_eq!(at_a.conflicts[0].mine, mac_text);
    assert_eq!(at_a.conflicts[0].theirs, ipad_text);
    assert_eq!(at_b.conflicts[0].mine, ipad_text);
    let merged = world.body(&a, PAGE);
    assert_eq!(merged, world.body(&b, PAGE));
    assert!(merged.contains("Written on the Mac.") && merged.contains("Written on the iPad."));
    assert_eq!(at_a.conflicts[0].merged, merged);

    // Exactly one of them keeps it.
    let keeps_a = at_a.conflicts[0].is_mine_to_keep(&a.key.id());
    let keeps_b = at_b.conflicts[0].is_mine_to_keep(&b.key.id());
    assert!(keeps_a != keeps_b);
    for (device, got) in [(&mut a, &at_a), (&mut b, &at_b)] {
        let mut store = device.replica.projection(&world.store);
        let me = device.key.id();
        let kept = exchange::keep_conflicts(
            &mut store,
            &got.conflicts,
            &me,
            "018f0000-0000-4000-8000-000000000001",
            "2026-12-01T10:00:00.000Z",
            "2026-12-01T10:00:00.001Z",
        );
        assert_eq!(kept, usize::from(got.conflicts[0].is_mine_to_keep(&me)));
        device.replica.commit(&store).unwrap();
    }
    let at_b = world.send(&mut a, &mut b);
    let at_a = world.send(&mut b, &mut a);
    assert!(
        at_a.conflicts.is_empty() && at_b.conflicts.is_empty(),
        "saving the pair is no new conflict"
    );

    for device in [&a, &b] {
        let versions = world.conflict_versions(device);
        assert_eq!(versions.len(), 2, "one pair, on both devices");
        let mine = versions.iter().find(|v| v["conflict"] == "mine").unwrap();
        let theirs = versions.iter().find(|v| v["conflict"] == "theirs").unwrap();
        let pair = [
            mine["body"].as_str().unwrap(),
            theirs["body"].as_str().unwrap(),
        ];
        assert!(pair.contains(&mac_text.as_str()) && pair.contains(&ipad_text.as_str()));
        assert_eq!(mine["title"], "Getting started");
    }
}

#[test]
fn edits_one_after_another_or_on_different_pages_are_no_conflict() {
    let (world, mut a, mut b) = two();
    world.edit_body(&mut a, PAGE, |body| format!("First.\n\n{body}"));
    assert!(world.send(&mut a, &mut b).conflicts.is_empty());
    world.edit_body(&mut b, PAGE, |body| format!("{body}\n\nThen this."));
    assert!(world.send(&mut b, &mut a).conflicts.is_empty());

    let other = "018f7000-0000-4000-8000-000000000002";
    world.edit_body(&mut a, PAGE, |body| format!("{body} More."));
    world.edit_body(&mut b, other, |body| format!("{body} Elsewhere."));
    assert!(world.send(&mut a, &mut b).conflicts.is_empty());
    assert!(world.send(&mut b, &mut a).conflicts.is_empty());
    assert_eq!(world.body(&a, PAGE), world.body(&b, PAGE));
}
