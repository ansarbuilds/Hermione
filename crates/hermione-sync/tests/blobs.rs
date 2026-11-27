//! E10: attachments sealed in parts, named by a keyed hash.

use hermione_sync::blobs::{self, PART};
use hermione_sync::envelope::{self, DeviceKey, Devices, Keyring, VaultKey};

#[test]
fn a_file_seals_in_parts_and_opens_whole() {
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    let device = DeviceKey::generate();
    let mut devices = Devices::default();
    devices.add(device.id());

    let file: Vec<u8> = (0..PART * 2 + 1000).map(|i| (i % 251) as u8).collect();
    let (name, parts) = blobs::seal_blob(&vault, &keys, &device, &file).unwrap();
    assert_eq!(parts.len(), 3);
    assert_eq!(name.len(), 64);
    assert_eq!(blobs::blob_name(&vault, &keys, &file).unwrap(), name);
    assert_eq!(
        blobs::open_blob(&name, &parts, &vault, &devices, &keys).unwrap(),
        file
    );

    // The same file in another vault, or under another key, has another name.
    let other = Keyring::new(VaultKey::generate(1));
    assert_ne!(blobs::blob_name(&vault, &other, &file).unwrap(), name);
    assert_ne!(
        blobs::blob_name(&envelope::new_vault_id(), &keys, &file).unwrap(),
        name
    );

    // Missing, reordered or swapped-in parts are refused.
    assert!(blobs::open_blob(&name, &parts[..2], &vault, &devices, &keys).is_err());
    let swapped = vec![parts[1].clone(), parts[0].clone(), parts[2].clone()];
    assert!(blobs::open_blob(&name, &swapped, &vault, &devices, &keys).is_err());
    let (other_name, other_parts) = blobs::seal_blob(&vault, &keys, &device, b"another").unwrap();
    assert!(blobs::open_blob(&name, &other_parts, &vault, &devices, &keys).is_err());
    assert!(blobs::open_blob(&other_name, &parts, &vault, &devices, &keys).is_err());
    assert_eq!(
        blobs::open_blob(&other_name, &other_parts, &vault, &devices, &keys).unwrap(),
        b"another"
    );

    // An empty file is one empty part; a stranger's parts don't open.
    let (empty, empty_parts) = blobs::seal_blob(&vault, &keys, &device, b"").unwrap();
    assert_eq!(empty_parts.len(), 1);
    assert!(
        blobs::open_blob(&empty, &empty_parts, &vault, &devices, &keys)
            .unwrap()
            .is_empty()
    );
    assert!(blobs::open_blob(&name, &parts, &vault, &Devices::default(), &keys).is_err());

    // After a key change the old name still checks out.
    let mut newer = keys.clone();
    newer.add(VaultKey::generate(2));
    assert!(blobs::open_blob(&name, &parts, &vault, &devices, &newer).is_ok());

    assert_eq!(
        blobs::parse_part_doc(&blobs::part_doc(&name, 3)),
        Some((name.clone(), 3))
    );
    assert_eq!(blobs::parse_part_doc("blob/short/1"), None);
    assert_eq!(blobs::parse_part_doc(&blobs::part_doc(&name, 0)), None);
}
