//! The recovery phrase, sealed key copies, and pairing a device by QR code.

use hermione_sync::envelope::{self, DeviceKey, Devices, Keyring, VaultKey};
use hermione_sync::keys::{BoxKey, KeyBox, KeyError, RecoveryPhrase, SignedBoxKey};
use hermione_sync::pairing::{Invite, PairError, INVITE_LIFE};

const NOW: u64 = 1_800_000_000;

fn two_epochs() -> Keyring {
    let mut keys = Keyring::new(VaultKey::generate(1));
    keys.add(VaultKey::generate(2));
    keys
}

fn same_keys(a: &Keyring, b: &Keyring) -> bool {
    a.all()
        .map(|key| (key.epoch(), *key.secret()))
        .eq(b.all().map(|key| (key.epoch(), *key.secret())))
}

#[test]
fn the_phrase_is_standard_bip39_and_forgiving_about_spacing() {
    // The BIP-39 test vector for 16 zero bytes.
    let zeros = RecoveryPhrase::parse("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about").unwrap();
    assert_eq!(zeros.words().len(), 12);
    let phrase = RecoveryPhrase::generate();
    let words = phrase.words();
    assert_eq!(words.len(), 12);
    let typed = format!(
        "  {}\n{}  ",
        words[..6].join("  ").to_uppercase(),
        words[6..].join(" ")
    );
    assert_eq!(
        RecoveryPhrase::parse(&typed).unwrap().lookup(),
        phrase.lookup()
    );
    assert!(phrase.is_word(3, &format!(" {} ", words[2].to_uppercase())));
    assert!(!phrase.is_word(3, &words[3]) || words[2] == words[3]);
    assert!(!phrase.is_word(0, &words[0]) && !phrase.is_word(13, "about"));

    // One wrong word fails the checksum (or isn't a word at all); so does a short phrase.
    let mut wrong = words.to_vec();
    wrong[4] = if wrong[4] == "zoo" {
        "zone".into()
    } else {
        "zoo".into()
    };
    let mistyped = RecoveryPhrase::parse(&wrong.join(" "));
    assert!(mistyped.is_err() || mistyped.unwrap().lookup() != phrase.lookup());
    assert_eq!(
        RecoveryPhrase::parse(&words[..11].join(" ")).err(),
        Some(KeyError::NotAPhrase)
    );
    assert_eq!(
        RecoveryPhrase::parse("not twelve real words at all here ok").err(),
        Some(KeyError::NotAPhrase)
    );
}

#[test]
fn the_phrase_opens_its_copy_and_nothing_else_does() {
    let keys = two_epochs();
    let phrase = RecoveryPhrase::generate();
    let sealed = KeyBox::for_phrase(&keys, &phrase.lock()).unwrap();
    let typed_again = RecoveryPhrase::parse(&phrase.words().join(" ")).unwrap();
    assert!(same_keys(
        &KeyBox::open_for_phrase(&sealed, &typed_again).unwrap(),
        &keys
    ));
    assert_eq!(
        KeyBox::open_for_phrase(&sealed, &RecoveryPhrase::generate()).err(),
        Some(KeyError::CantOpen)
    );
    let mut changed = sealed.clone();
    *changed.last_mut().unwrap() ^= 1;
    assert_eq!(
        KeyBox::open_for_phrase(&changed, &phrase).err(),
        Some(KeyError::CantOpen)
    );
    // The access key and lookup come from the phrase, the same every time.
    assert_eq!(typed_again.access_key().id(), phrase.access_key().id());
}

#[test]
fn a_key_box_opens_only_on_its_device() {
    let keys = two_epochs();
    let (device, box_key) = (DeviceKey::generate(), BoxKey::generate());
    let signed = SignedBoxKey::new(&device, &box_key);
    let sealed = KeyBox::for_device(&keys, &signed).unwrap();
    assert!(same_keys(
        &KeyBox::open_for_device(&sealed, &device, &box_key).unwrap(),
        &keys
    ));
    let (other, other_box) = (DeviceKey::generate(), BoxKey::generate());
    assert!(KeyBox::open_for_device(&sealed, &other, &other_box).is_err());

    // Someone swapping in their own box key under this device's name is caught.
    let mut swapped = signed.clone();
    swapped.box_key = other_box.public();
    assert_eq!(
        KeyBox::for_device(&keys, &swapped).err(),
        Some(KeyError::BadSignature)
    );
}

#[test]
fn pairing_by_qr_code_hands_over_the_keys() {
    let vault = envelope::new_vault_id();
    let keys = two_epochs();
    let paired = DeviceKey::generate();
    let invite = Invite::new("https://relay.example.com/sync", vault, NOW);
    assert!(invite.qr_svg().contains("<svg"));

    // The new device scans the link.
    let scanned = Invite::parse(&invite.link()).unwrap();
    assert_eq!(
        (scanned.relay.as_str(), scanned.vault, scanned.mailbox()),
        ("https://relay.example.com/sync", vault, invite.mailbox())
    );
    let (new_device, new_box) = (DeviceKey::generate(), BoxKey::generate());
    let hello = scanned
        .hello(&new_device, &new_box, "Test iPad", NOW + 10)
        .unwrap();

    // The paired device opens it; both screens show the same code.
    let opened = invite.open_hello(&hello, NOW + 20).unwrap();
    assert_eq!(
        (opened.name.as_str(), opened.key.device),
        ("Test iPad", new_device.id())
    );
    let code = invite.code(&opened.key);
    assert_eq!(
        code,
        scanned.code(&SignedBoxKey::new(&new_device, &new_box))
    );
    assert_eq!(code.len(), 7);

    // Confirmed: the welcome carries every key, signed by the paired device.
    let welcome = invite.welcome(&opened, &paired, &keys).unwrap();
    let joined = scanned
        .open_welcome(&welcome, &new_device, &new_box)
        .unwrap();
    assert_eq!(joined.from, paired.id());
    assert!(same_keys(&joined.keys, &keys));

    // And the keys work: an envelope the paired device seals opens on the new one.
    let mut devices = Devices::default();
    devices.add(paired.id());
    let sealed = envelope::seal(
        &vault,
        "vault",
        1,
        &paired,
        keys.current().unwrap(),
        b"hello",
    )
    .unwrap();
    assert_eq!(
        envelope::open(&sealed, &vault, &devices, &joined.keys)
            .unwrap()
            .payload,
        b"hello"
    );
}

#[test]
fn pairing_refuses_late_foreign_and_glimpsed_attempts() {
    let vault = envelope::new_vault_id();
    let invite = Invite::new("https://relay.example.com", vault, NOW);
    let (device, box_key) = (DeviceKey::generate(), BoxKey::generate());

    assert_eq!(
        invite
            .hello(&device, &box_key, "Late", NOW + INVITE_LIFE + 1)
            .err(),
        Some(PairError::Expired)
    );
    let hello = invite.hello(&device, &box_key, "Phone", NOW).unwrap();
    assert_eq!(
        invite.open_hello(&hello, NOW + INVITE_LIFE + 1).err(),
        Some(PairError::Expired)
    );

    // A different invite's secret doesn't open it.
    let other = Invite::new("https://relay.example.com", vault, NOW);
    assert_eq!(
        other.open_hello(&hello, NOW).err(),
        Some(PairError::CantOpen)
    );

    // Someone who glimpsed the QR code and answered first gets a different code on screen.
    let (intruder, intruder_box) = (DeviceKey::generate(), BoxKey::generate());
    let theirs = invite
        .open_hello(
            &invite
                .hello(&intruder, &intruder_box, "Phone", NOW)
                .unwrap(),
            NOW,
        )
        .unwrap();
    assert_ne!(
        invite.code(&theirs.key),
        invite.code(&SignedBoxKey::new(&device, &box_key))
    );

    // A welcome for another device, or not signed by who it says, doesn't open.
    let keys = Keyring::new(VaultKey::generate(1));
    let paired = DeviceKey::generate();
    let mine = invite.open_hello(&hello, NOW).unwrap();
    let welcome = invite.welcome(&mine, &paired, &keys).unwrap();
    assert!(invite
        .open_welcome(&welcome, &intruder, &intruder_box)
        .is_err());
    let mut changed = welcome.clone();
    changed[40] ^= 1;
    assert_eq!(
        invite.open_welcome(&changed, &device, &box_key).err(),
        Some(PairError::CantOpen)
    );

    for bad in [
        "",
        "https://example.com",
        "hermione://pair?v=2",
        "hermione://pair?v=1&vault=00&secret=00&expires=1&relay=x",
    ] {
        assert_eq!(
            Invite::parse(bad).err(),
            Some(PairError::NotAnInvite),
            "{bad}"
        );
    }
}
