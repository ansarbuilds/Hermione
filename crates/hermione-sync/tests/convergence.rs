//! E12: three simulated devices make random edits and receive each other's
//! envelopes late, out of order and more than once. Whatever happens, once
//! everything has arrived they must hold the same workspace.
//!
//! The repair step (packages/core/src/repair.ts) is a pure function of that
//! workspace, so equal projections mean every device also shows the same
//! repaired result.

use std::path::Path;

use hermione_sync::envelope::{self, DeviceKey, Keyring, Sequences, VaultKey};
use hermione_sync::exchange::{self, Outbox};
use hermione_sync::Replica;
use serde_json::{json, Value};

/// A small, seeded random number generator, so a failure can be replayed.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift64*
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    fn chance(&mut self, percent: u64) -> bool {
        self.next() % 100 < percent
    }

    fn pick<'a, T>(&mut self, items: &'a [T]) -> Option<&'a T> {
        if items.is_empty() {
            None
        } else {
            Some(&items[self.below(items.len())])
        }
    }
}

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/core/fixtures/upgrade/v3/workspace.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

struct Device {
    name: &'static str,
    key: DeviceKey,
    replica: Replica,
    outbox: Outbox,
    seen: Sequences,
    made: usize,
}

const WORDS: [&str; 8] = [
    "alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel",
];

/// One random edit, made the way the app would: read the file, change it, save it.
fn random_edit(device: &mut Device, rng: &mut Rng, local: &Value) {
    let mut store = device.replica.projection(local);
    let workspace = &mut store["workspaces"]["hermione"];
    let issue_ids: Vec<String> = workspace["issues"]
        .as_object()
        .unwrap()
        .keys()
        .cloned()
        .collect();
    let page_ids: Vec<String> = workspace["pages"]
        .as_object()
        .unwrap()
        .keys()
        .cloned()
        .collect();
    device.made += 1;
    let tag = format!("{}-{}", device.name, device.made);
    let word = WORDS[rng.below(WORDS.len())];
    match rng.below(11) {
        0 => {
            if let Some(id) = rng.pick(&issue_ids) {
                workspace["issues"][id]["summary"] = json!(format!("{word} from {tag}"));
            }
        }
        1 => {
            if let Some(id) = rng.pick(&issue_ids) {
                workspace["issues"][id]["priority"] =
                    json!(["lowest", "low", "medium", "high", "highest"][rng.below(5)]);
                workspace["issues"][id]["storyPoints"] = json!(rng.below(13));
            }
        }
        2 => {
            // Typing into the middle of a description.
            if let Some(id) = rng.pick(&issue_ids) {
                let text = workspace["issues"][id]["description"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let chars: Vec<char> = text.chars().collect();
                let at = rng.below(chars.len() + 1);
                let typed: String = chars[..at]
                    .iter()
                    .chain(format!(" {word} ").chars().collect::<Vec<_>>().iter())
                    .chain(chars[at..].iter())
                    .collect();
                workspace["issues"][id]["description"] = json!(typed);
            }
        }
        3 => {
            if let Some(id) = rng.pick(&issue_ids) {
                let comment = json!({ "id": format!("comment-{tag}"), "authorId": "u", "body": word, "createdAt": format!("2026-12-01T00:00:{:02}.000Z", rng.below(60)) });
                workspace["issues"][id]["comments"]
                    .as_array_mut()
                    .unwrap()
                    .push(comment);
            }
        }
        4 => {
            if let Some(id) = rng.pick(&issue_ids) {
                let comments = workspace["issues"][id]["comments"].as_array_mut().unwrap();
                if !comments.is_empty() {
                    let at = rng.below(comments.len());
                    comments.remove(at);
                }
            }
        }
        5 => {
            if let Some(id) = rng.pick(&issue_ids) {
                let labels = workspace["issues"][id]["labels"].as_array_mut().unwrap();
                if rng.chance(50) || labels.is_empty() {
                    labels.push(json!(word));
                } else {
                    let at = rng.below(labels.len());
                    labels.remove(at);
                }
            }
        }
        6 => {
            // A new issue, numbered on this device alone, so numbers can clash.
            if let Some(id) = rng.pick(&issue_ids) {
                let mut issue = workspace["issues"][id].clone();
                let top = workspace["issues"]
                    .as_object()
                    .unwrap()
                    .values()
                    .filter_map(|issue| issue["number"].as_u64())
                    .max()
                    .unwrap_or(0);
                let new_id = format!("issue-{tag}");
                issue["id"] = json!(new_id);
                issue["number"] = json!(top + 1);
                issue["summary"] = json!(format!("New {word}"));
                issue["comments"] = json!([]);
                workspace["issues"][new_id.as_str()] = issue;
            }
        }
        7 => {
            if issue_ids.len() > 3 {
                let id = rng.pick(&issue_ids).unwrap().clone();
                workspace["issues"].as_object_mut().unwrap().remove(&id);
            }
        }
        8 => {
            if let Some(id) = rng.pick(&page_ids) {
                let body = workspace["pages"][id]["body"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let lines: Vec<&str> = body.lines().collect();
                let at = rng.below(lines.len() + 1);
                let line = format!("{word} ({tag})");
                let edited: Vec<&str> = lines[..at]
                    .iter()
                    .copied()
                    .chain([line.as_str()])
                    .chain(lines[at..].iter().copied())
                    .collect();
                workspace["pages"][id]["body"] = json!(edited.join("\n"));
            }
        }
        9 => {
            // Moving a page, so two devices can move pages under each other.
            if let (Some(page), Some(parent)) =
                (rng.pick(&page_ids).cloned(), rng.pick(&page_ids).cloned())
            {
                workspace["pages"][page.as_str()]["parentId"] = if page == parent {
                    Value::Null
                } else {
                    json!(parent)
                };
            }
        }
        _ => {
            store["order"] = json!(if rng.chance(50) {
                ["hermione", "side-project"]
            } else {
                ["side-project", "hermione"]
            });
        }
    }
    device.replica.commit(&store).unwrap();
}

/// An envelope on its way to one device.
struct InFlight {
    to: usize,
    bytes: Vec<u8>,
}

/// Returns whether the devices had drifted apart before the last deliveries.
fn run(seed: u64, steps: usize) -> bool {
    let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let store = fixture();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    let device_keys = [
        DeviceKey::generate(),
        DeviceKey::generate(),
        DeviceKey::generate(),
    ];
    let mut devices_list = envelope::Devices::default();
    for key in &device_keys {
        devices_list.add(key.id());
    }

    let mut first = Replica::import(&device_keys[0].id(), &store).unwrap();
    let saved = first.save();
    let mut devices: Vec<Device> = device_keys
        .into_iter()
        .zip(["a", "b", "c"])
        .map(|(key, name)| {
            let mut replica = Replica::load(&key.id(), &saved).unwrap();
            Device {
                name,
                outbox: Outbox::from_snapshot(&mut replica),
                replica,
                key,
                seen: Sequences::default(),
                made: 0,
            }
        })
        .collect();

    let mut network: Vec<InFlight> = Vec::new();
    let deliver = |device: &mut Device, bytes: Vec<u8>| {
        let got = exchange::receive(
            &mut device.replica,
            &[bytes],
            &vault,
            &devices_list,
            &keys,
            &mut device.seen,
        );
        assert!(
            got.refused.is_empty(),
            "seed {seed}: refused {:?}",
            got.refused
        );
    };

    for _ in 0..steps {
        let who = rng.below(3);
        random_edit(&mut devices[who], &mut rng, &store);
        if rng.chance(60) {
            // Send: each other device gets a copy, maybe two.
            let device = &mut devices[who];
            for bytes in device
                .outbox
                .seal(&mut device.replica, &vault, &device.key, &keys)
                .unwrap()
            {
                for to in (0..3).filter(|to| *to != who) {
                    network.push(InFlight {
                        to,
                        bytes: bytes.clone(),
                    });
                    if rng.chance(15) {
                        network.push(InFlight {
                            to,
                            bytes: bytes.clone(),
                        });
                    }
                }
            }
        }
        // Some of what's in flight arrives, in any order.
        for _ in 0..rng.below(4) {
            if !network.is_empty() {
                let flight = network.swap_remove(rng.below(network.len()));
                deliver(&mut devices[flight.to], flight.bytes);
            }
        }
    }

    // Before the last deliveries the devices really have drifted apart.
    let apart: Vec<Value> = devices
        .iter()
        .map(|device| device.replica.projection(&store))
        .collect();
    let drifted = apart[0] != apart[1] || apart[1] != apart[2];

    // Everyone sends what's left, and everything arrives, shuffled.
    for (who, device) in devices.iter_mut().enumerate() {
        for bytes in device
            .outbox
            .seal(&mut device.replica, &vault, &device.key, &keys)
            .unwrap()
        {
            for to in (0..3).filter(|to| *to != who) {
                network.push(InFlight {
                    to,
                    bytes: bytes.clone(),
                });
            }
        }
    }
    while !network.is_empty() {
        let flight = network.swap_remove(rng.below(network.len()));
        deliver(&mut devices[flight.to], flight.bytes);
    }

    let results: Vec<Value> = devices
        .iter()
        .map(|device| device.replica.projection(&store))
        .collect();
    assert_ne!(
        results[0],
        first.projection(&store),
        "seed {seed}: no edit landed"
    );
    assert_eq!(results[0], results[1], "seed {seed}: a and b differ");
    assert_eq!(results[0], results[2], "seed {seed}: a and c differ");

    // And a device that saves and reloads holds the same.
    let reloaded = Replica::load(b"reloaded", &devices[1].replica.save()).unwrap();
    assert_eq!(
        reloaded.projection(&store),
        results[0],
        "seed {seed}: reload differs"
    );
    drifted
}

/// Six seeds by default, to keep CI quick. For a long hunt:
/// `CONVERGENCE_SEEDS=300 cargo test --release --test convergence`.
#[test]
fn three_devices_converge_whatever_the_order() {
    let seeds: u64 = std::env::var("CONVERGENCE_SEEDS")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(6);
    let drifted = (0..seeds).filter(|seed| run(*seed, 40)).count();
    assert!(
        drifted as u64 * 2 > seeds,
        "most runs should drift apart before converging ({drifted} of {seeds})"
    );
}
