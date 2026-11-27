//! E7: two devices on the same network sync with no relay, and pass on a
//! third device's changes; strangers and removed devices are turned away.

use std::collections::BTreeMap;
use std::net::{TcpListener, UdpSocket};
use std::path::Path;
use std::thread;
use std::time::Duration;

use hermione_sync::envelope::{self, DeviceKey, Devices, Keyring, Sequences, VaultId, VaultKey};
use hermione_sync::exchange::{self, Outbox};
use hermione_sync::nearby::{self, Beacon, EnvelopeLog, Local, NearbyError};
use hermione_sync::Replica;
use serde_json::{json, Value};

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
    log: EnvelopeLog,
}

impl Device {
    fn edit(&mut self, store: &Value, summary: &str, vault: &VaultId, keys: &Keyring) {
        let mut next = self.replica.projection(store);
        let workspace = &mut next["workspaces"]["hermione"]["issues"];
        let id = workspace
            .as_object()
            .unwrap()
            .keys()
            .next()
            .unwrap()
            .clone();
        workspace[id.as_str()]["summary"] = json!(summary);
        self.replica.commit(&next).unwrap();
        for bytes in self
            .outbox
            .seal(&mut self.replica, vault, &self.key, keys)
            .unwrap()
        {
            self.log.add(bytes);
        }
    }

    fn take(
        &mut self,
        envelopes: Vec<Vec<u8>>,
        vault: &VaultId,
        devices: &Devices,
        keys: &Keyring,
    ) {
        for bytes in envelopes {
            let got = exchange::receive(
                &mut self.replica,
                std::slice::from_ref(&bytes),
                vault,
                devices,
                keys,
                &mut self.seen,
            );
            assert!(got.refused.is_empty(), "{:?}", got.refused);
            self.log.add(bytes);
        }
    }

    fn summary(&self, store: &Value) -> Value {
        let projection = self.replica.projection(store);
        let issues = &projection["workspaces"]["hermione"]["issues"];
        let id = issues.as_object().unwrap().keys().next().unwrap().clone();
        issues[id.as_str()]["summary"].clone()
    }
}

fn setup(count: usize) -> (Value, VaultId, Keyring, Devices, Vec<Device>) {
    let store = fixture();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    let device_keys: Vec<DeviceKey> = (0..count).map(|_| DeviceKey::generate()).collect();
    let mut devices = Devices::default();
    for key in &device_keys {
        devices.add(key.id());
    }
    let saved = Replica::import(&device_keys[0].id(), &store)
        .unwrap()
        .save();
    let list = device_keys
        .into_iter()
        .map(|key| {
            let mut replica = Replica::load(&key.id(), &saved).unwrap();
            Device {
                outbox: Outbox::from_snapshot(&mut replica),
                replica,
                key,
                seen: Sequences::default(),
                log: EnvelopeLog::default(),
            }
        })
        .collect();
    (store, vault, keys, devices, list)
}

/// One sync over a real TCP connection on this machine: `server` answers, `client` connects.
fn sync(
    server: &Device,
    client: &Device,
    vault: &VaultId,
    devices: &Devices,
) -> (
    Result<nearby::Exchanged, NearbyError>,
    Result<nearby::Exchanged, NearbyError>,
) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    thread::scope(|scope| {
        let answering = scope.spawn(|| {
            let (stream, _) = listener.accept().unwrap();
            nearby::answer(
                stream,
                &Local {
                    vault,
                    device: &server.key,
                    devices,
                },
                &server.log,
            )
        });
        let asked = nearby::sync_with(
            address,
            &Local {
                vault,
                device: &client.key,
                devices,
            },
            &client.log,
        );
        (answering.join().unwrap(), asked)
    })
}

#[test]
fn two_devices_sync_over_the_local_network_and_pass_on_a_third() {
    let (store, vault, keys, devices, mut list) = setup(3);
    list[0].edit(&store, "From the Mac", &vault, &keys);
    list[2].edit(&store, "From the iPhone", &vault, &keys);

    // The iPhone and the Mac meet first.
    let (at_mac, at_phone) = sync(&list[0], &list[2], &vault, &devices);
    let (at_mac, at_phone) = (at_mac.unwrap(), at_phone.unwrap());
    assert_eq!(at_mac.peer, list[2].key.id());
    assert_eq!(at_phone.peer, list[0].key.id());
    assert_eq!((at_mac.sent, at_phone.sent), (1, 1));
    list[0].take(at_mac.received, &vault, &devices, &keys);
    list[2].take(at_phone.received, &vault, &devices, &keys);
    assert_eq!(list[0].summary(&store), list[2].summary(&store));

    // Later the iPad meets only the Mac, and gets the iPhone's change too.
    let (at_ipad, at_mac) = sync(&list[1], &list[0], &vault, &devices);
    let (at_ipad, at_mac) = (at_ipad.unwrap(), at_mac.unwrap());
    assert_eq!(at_mac.received.len(), 0);
    assert_eq!((at_ipad.sent, at_mac.sent), (0, 2));
    list[1].take(at_ipad.received, &vault, &devices, &keys);
    assert_eq!(list[1].summary(&store), list[0].summary(&store));
    assert_eq!(
        list[0].replica.projection(&store),
        list[1].replica.projection(&store)
    );

    // Meeting again sends nothing.
    let (again, back) = sync(&list[0], &list[1], &vault, &devices);
    assert_eq!(again.unwrap().sent + back.unwrap().sent, 0);
}

#[test]
fn a_stranger_or_a_removed_device_is_turned_away() {
    let (store, vault, keys, mut devices, mut list) = setup(2);
    list[0].edit(&store, "Private", &vault, &keys);

    // A device that isn't on the list.
    let stranger = Device {
        key: DeviceKey::generate(),
        replica: Replica::import(b"stranger", &store).unwrap(),
        outbox: Outbox::default(),
        seen: Sequences::default(),
        log: EnvelopeLog::default(),
    };
    let (at_mac, at_stranger) = sync(&list[0], &stranger, &vault, &devices);
    assert!(matches!(at_mac, Err(NearbyError::Untrusted)));
    assert!(at_stranger.is_err());

    // A removed device.
    devices.revoke_from(list[1].key.id(), 2);
    let (at_mac, at_removed) = sync(&list[0], &list[1], &vault, &devices);
    assert!(matches!(at_mac, Err(NearbyError::Untrusted)));
    assert!(at_removed.is_err());
    assert_eq!(list[1].log.len(), 0);
}

#[test]
fn someone_pretending_to_be_a_device_fails_the_signature() {
    let (store, vault, keys, devices, mut list) = setup(2);
    list[0].edit(&store, "Private", &vault, &keys);
    // An impostor claims the iPad's id but holds a different key.
    let impostor_key = DeviceKey::generate();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let mac = &list[0];
    let ipad_id = list[1].key.id();
    let at_mac = thread::scope(|scope| {
        let answering = scope.spawn(|| {
            let (stream, _) = listener.accept().unwrap();
            nearby::answer(
                stream,
                &Local {
                    vault: &vault,
                    device: &mac.key,
                    devices: &devices,
                },
                &mac.log,
            )
        });
        // Speak the protocol by hand with the borrowed id.
        use std::io::{Read, Write};
        let mut stream = std::net::TcpStream::connect(address).unwrap();
        let frame = |stream: &mut std::net::TcpStream, bytes: &[u8]| {
            stream
                .write_all(&(bytes.len() as u32).to_be_bytes())
                .unwrap();
            stream.write_all(bytes).unwrap();
        };
        let mut hello = b"HMNH".to_vec();
        hello.push(1);
        hello.extend_from_slice(&vault);
        hello.extend_from_slice(&ipad_id);
        hello.extend_from_slice(&[7u8; 32]);
        frame(&mut stream, &hello);
        let mut len = [0u8; 4];
        stream.read_exact(&mut len).unwrap();
        let mut theirs = vec![0u8; u32::from_be_bytes(len) as usize];
        stream.read_exact(&mut theirs).unwrap();
        frame(&mut stream, &impostor_key.sign(b"anything"));
        answering.join().unwrap()
    });
    assert!(matches!(at_mac, Err(NearbyError::BadSignature)));
}

#[test]
fn beacons_are_recognised_only_within_the_vault() {
    let (_, vault, keys, _, list) = setup(2);
    let beacon = Beacon::new(&vault, &keys, &list[0].key, 51_000).unwrap();
    let parsed = Beacon::parse(&beacon.to_bytes()).unwrap();
    assert_eq!(parsed, beacon);
    assert!(parsed.is_ours(&vault, &keys, &list[1].key.id()));
    // Not our own, not another vault's.
    assert!(!parsed.is_ours(&vault, &keys, &list[0].key.id()));
    assert!(!parsed.is_ours(
        &vault,
        &Keyring::new(VaultKey::generate(1)),
        &list[1].key.id()
    ));
    assert!(!parsed.is_ours(&envelope::new_vault_id(), &keys, &list[1].key.id()));
    assert!(Beacon::parse(b"HMNB").is_none());

    // After a key change, a device that knows both epochs still recognises it.
    let mut newer = keys.clone();
    newer.add(VaultKey::generate(2));
    assert!(parsed.is_ours(&vault, &newer, &list[1].key.id()));

    // Discovery, sent straight to a socket on this machine rather than broadcast.
    let listening = UdpSocket::bind("127.0.0.1:0").unwrap();
    let sender = UdpSocket::bind("127.0.0.1:0").unwrap();
    sender
        .send_to(&beacon.to_bytes(), listening.local_addr().unwrap())
        .unwrap();
    sender
        .send_to(b"noise", listening.local_addr().unwrap())
        .unwrap();
    let found = nearby::discover(
        &listening,
        Duration::from_millis(300),
        &vault,
        &keys,
        &list[1].key.id(),
    )
    .unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].0, list[0].key.id());
    assert_eq!(found[0].1.port(), 51_000);
}

#[test]
fn the_log_keeps_what_it_holds_and_reads_back() {
    let (store, vault, keys, _, mut list) = setup(1);
    list[0].edit(&store, "One", &vault, &keys);
    list[0].edit(&store, "Two", &vault, &keys);
    list[0].edit(&store, "Three", &vault, &keys);
    let log = &list[0].log;
    assert_eq!(log.len(), 3);
    let again = EnvelopeLog::from_bytes(&log.to_bytes());
    assert_eq!(again.summary(), log.summary());
    assert_eq!(again.missing_for(&Default::default()).len(), 3);
    assert!(!again
        .clone()
        .add(log.missing_for(&Default::default())[0].clone()));
    let mut trimmed = again.clone();
    let (key, _) = again.summary().into_iter().next().unwrap();
    trimmed.forget_through(&key.0, &key.1, 2);
    assert_eq!(trimmed.len(), 1);
    assert!(!EnvelopeLog::default().add(b"not an envelope".to_vec()));
}

#[test]
fn a_trimmed_log_isnt_refilled_and_keeps_what_is_unsent() {
    let (store, vault, keys, devices, mut list) = setup(2);
    let (a_id, b_id) = (list[0].key.id(), list[1].key.id());
    for word in ["one", "two", "three"] {
        list[0].edit(&store, word, &vault, &keys);
    }
    let (at_b, at_a) = sync(&list[1], &list[0], &vault, &devices);
    at_a.unwrap();
    list[1].take(at_b.unwrap().received, &vault, &devices, &keys);
    assert_eq!(list[1].log.len(), 3);
    let doc = list[0].log.summary().keys().next().unwrap().1.clone();

    // B took a snapshot of the document: A's three go. A has uploaded only two of its own.
    assert_eq!(list[1].log.trim_doc(&doc, &b_id, 0), 3);
    assert_eq!(list[0].log.trim_doc(&doc, &a_id, 2), 2);
    assert_eq!(list[0].log.len(), 1, "the unsent one stays");
    assert_eq!(list[1].log.summary()[&(a_id, doc.clone())], 3);

    // Syncing again sends nothing back to B, though A still holds number 3.
    let (at_b, at_a) = sync(&list[1], &list[0], &vault, &devices);
    assert!(at_b.unwrap().received.is_empty());
    assert!(at_a.unwrap().received.is_empty());
    let replayed = list[0].log.missing_for(&BTreeMap::new());
    assert!(!list[1].log.add(replayed[0].clone()), "below the floor");

    // New edits still flow, and floors survive a restart.
    list[0].edit(&store, "four", &vault, &keys);
    let (at_b, at_a) = sync(&list[1], &list[0], &vault, &devices);
    at_a.unwrap();
    let sent = at_b.unwrap().received;
    assert_eq!(sent.len(), 1);
    list[1].take(sent, &vault, &devices, &keys);
    assert_eq!(list[1].summary(&store), json!("four"));
    let mut back = EnvelopeLog::from_bytes(&list[1].log.to_bytes());
    back.load_floors(&list[1].log.floors_json());
    assert_eq!(back.summary(), list[1].log.summary());
}
