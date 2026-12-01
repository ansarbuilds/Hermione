//! Keys beyond the envelope: the recovery phrase, and sealed copies of the
//! vault keys for a device or for the phrase (decision 004, section 4).
//!
//! A device has two keys: its Ed25519 [`DeviceKey`] (who it is) and an X25519
//! [`BoxKey`] (how others hand it the vault keys). It signs its box key with
//! its device key, so nobody can swap in their own box key for it.
//!
//! A [`KeyBox`] is every vault key a device should hold, sealed for one box
//! key (another device) or for the recovery phrase.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use ed25519_dalek::{Signature, VerifyingKey};
use hkdf::Hkdf;
use crate::random;
use sha2::Sha256;
use x25519_dalek::{PublicKey, StaticSecret};
use zeroize::Zeroizing;

use crate::envelope::{DeviceId, DeviceKey, Keyring, VaultKey};

#[derive(Debug, PartialEq, Eq)]
pub enum KeyError {
    /// Not twelve words from the list, or a word is mistyped (the last word is a checksum).
    NotAPhrase,
    /// A sealed copy didn't open: wrong key, changed, or not one of ours.
    CantOpen,
    /// A box key's signature doesn't match its device.
    BadSignature,
}

impl std::fmt::Display for KeyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            KeyError::NotAPhrase => {
                "Those aren't the 12 words. Check each one; a single wrong word shows here."
            }
            KeyError::CantOpen => "The keys didn't open.",
            KeyError::BadSignature => "That device's key isn't signed by it.",
        })
    }
}

impl std::error::Error for KeyError {}

fn derive(ikm: &[u8], salt: &[u8], info: &[&[u8]]) -> Zeroizing<[u8; 32]> {
    let mut out = Zeroizing::new([0; 32]);
    Hkdf::<Sha256>::new(Some(salt), ikm)
        .expand_multi_info(info, out.as_mut())
        .expect("32 bytes is a valid HKDF length");
    out
}

/// 12 words (BIP-39, English): 128 random bits and a checksum. The phrase is
/// a master key: with it, a new device can open the vault.
pub struct RecoveryPhrase {
    entropy: Zeroizing<[u8; 16]>,
}

impl RecoveryPhrase {
    pub fn generate() -> RecoveryPhrase {
        let mut entropy = Zeroizing::new([0; 16]);
        random::fill(entropy.as_mut());
        RecoveryPhrase { entropy }
    }

    /// Typed or pasted words. Case, extra spaces and line breaks don't matter.
    pub fn parse(text: &str) -> Result<RecoveryPhrase, KeyError> {
        let words = Zeroizing::new(
            text.split_whitespace()
                .map(str::to_lowercase)
                .collect::<Vec<_>>()
                .join(" "),
        );
        let mnemonic = bip39::Mnemonic::parse_in_normalized(bip39::Language::English, &words)
            .map_err(|_| KeyError::NotAPhrase)?;
        let entropy = Zeroizing::new(mnemonic.to_entropy());
        let entropy: [u8; 16] = entropy
            .as_slice()
            .try_into()
            .map_err(|_| KeyError::NotAPhrase)?;
        Ok(RecoveryPhrase {
            entropy: Zeroizing::new(entropy),
        })
    }

    /// The 12 words, to show once.
    pub fn words(&self) -> Zeroizing<Vec<String>> {
        let mnemonic =
            bip39::Mnemonic::from_entropy_in(bip39::Language::English, self.entropy.as_ref())
                .expect("16 bytes is a valid BIP-39 length");
        Zeroizing::new(mnemonic.words().map(str::to_string).collect())
    }

    /// Whether `answer` is word number `position` (from 1), for the "type three words back" step.
    pub fn is_word(&self, position: usize, answer: &str) -> bool {
        position >= 1
            && self
                .words()
                .get(position - 1)
                .is_some_and(|word| *word == answer.trim().to_lowercase())
    }

    fn part(&self, label: &str) -> Zeroizing<[u8; 32]> {
        derive(
            self.entropy.as_ref(),
            b"hermione/recovery/v1",
            &[label.as_bytes()],
        )
    }

    /// Where the relay keeps this phrase's sealed copy. It reveals nothing about the phrase.
    pub fn lookup(&self) -> [u8; 16] {
        self.part("lookup")[..16]
            .try_into()
            .expect("16 of 32 bytes")
    }

    /// The key that proves to the relay someone holds the phrase, without sending it.
    pub fn access_key(&self) -> DeviceKey {
        DeviceKey::from_bytes(&self.part("access"))
    }

    /// The phrase's X25519 key. Its public half is all a device needs to
    /// seal a new key epoch for the phrase, so devices never keep the phrase.
    fn box_key(&self) -> BoxKey {
        BoxKey::from_bytes(*self.part("box"))
    }

    /// What devices keep so they can reseal the vault keys for this phrase
    /// after a key change: nothing in it opens anything.
    pub fn lock(&self) -> RecoveryLock {
        RecoveryLock {
            box_key: self.box_key().public(),
            lookup: self.lookup(),
            access: self.access_key().id(),
        }
    }
}

/// The public side of a recovery phrase, kept in the vault document.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RecoveryLock {
    /// Seal vault keys for the phrase with this.
    pub box_key: [u8; 32],
    /// Where the relay files the sealed copy.
    pub lookup: [u8; 16],
    /// The public half of the phrase's access key, which the relay checks.
    pub access: DeviceId,
}

/// A device's X25519 key, for receiving vault keys.
pub struct BoxKey(StaticSecret);

impl BoxKey {
    pub fn generate() -> BoxKey {
        BoxKey(StaticSecret::from(*random::bytes32()))
    }

    pub fn from_bytes(secret: [u8; 32]) -> BoxKey {
        BoxKey(StaticSecret::from(secret))
    }

    pub fn secret(&self) -> Zeroizing<[u8; 32]> {
        Zeroizing::new(self.0.to_bytes())
    }

    pub fn public(&self) -> [u8; 32] {
        PublicKey::from(&self.0).to_bytes()
    }
}

const BOX_KEY_CONTEXT: &[u8] = b"hermione/box-key/v1";

/// A device's box key, signed by the device: what other devices seal for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignedBoxKey {
    pub device: DeviceId,
    pub box_key: [u8; 32],
    pub signature: [u8; 64],
}

impl SignedBoxKey {
    pub fn new(device: &DeviceKey, box_key: &BoxKey) -> SignedBoxKey {
        let public = box_key.public();
        SignedBoxKey {
            device: device.id(),
            box_key: public,
            signature: device.sign(&[BOX_KEY_CONTEXT, &device.id(), &public].concat()),
        }
    }

    pub fn verify(&self) -> Result<(), KeyError> {
        let key = VerifyingKey::from_bytes(&self.device).map_err(|_| KeyError::BadSignature)?;
        key.verify_strict(
            &[BOX_KEY_CONTEXT, &self.device, &self.box_key].concat(),
            &Signature::from_bytes(&self.signature),
        )
        .map_err(|_| KeyError::BadSignature)
    }
}

/// Every vault key, as bytes to seal: a count, then each epoch and secret.
fn keys_bytes(keys: &Keyring) -> Zeroizing<Vec<u8>> {
    let all: Vec<&VaultKey> = keys.all().collect();
    let mut out = Zeroizing::new(Vec::with_capacity(2 + all.len() * 36));
    out.extend_from_slice(&(all.len() as u16).to_be_bytes());
    for key in all {
        out.extend_from_slice(&key.epoch().to_be_bytes());
        out.extend_from_slice(key.secret());
    }
    out
}

fn keys_from(bytes: &[u8]) -> Result<Keyring, KeyError> {
    let count = u16::from_be_bytes(
        bytes
            .get(..2)
            .ok_or(KeyError::CantOpen)?
            .try_into()
            .expect("2 bytes"),
    ) as usize;
    if bytes.len() != 2 + count * 36 {
        return Err(KeyError::CantOpen);
    }
    let mut ring = Keyring::default();
    for chunk in bytes[2..].as_chunks::<36>().0 {
        let epoch = u32::from_be_bytes(chunk[..4].try_into().expect("4 bytes"));
        ring.add(VaultKey::from_bytes(
            epoch,
            chunk[4..].try_into().expect("32 bytes"),
        ));
    }
    Ok(ring)
}

fn seal(key: &[u8; 32], aad: &[u8], plaintext: &[u8]) -> Vec<u8> {
    let mut nonce = [0; 24];
    random::fill(&mut nonce);
    let sealed = XChaCha20Poly1305::new_from_slice(key).expect("keys are 32 bytes")
        .encrypt(
            &XNonce::try_from(&(&nonce)[..]).expect("nonces are 24 bytes"),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .expect("sealing a small buffer can't fail");
    [&nonce[..], &sealed].concat()
}

fn unseal(key: &[u8; 32], aad: &[u8], sealed: &[u8]) -> Result<Zeroizing<Vec<u8>>, KeyError> {
    if sealed.len() < 24 {
        return Err(KeyError::CantOpen);
    }
    let (nonce, body) = sealed.split_at(24);
    XChaCha20Poly1305::new_from_slice(key).expect("keys are 32 bytes")
        .decrypt(&XNonce::try_from(&(nonce)[..]).expect("nonces are 24 bytes"), Payload { msg: body, aad })
        .map(Zeroizing::new)
        .map_err(|_| KeyError::CantOpen)
}

/// Sealed vault keys, as stored on the relay.
pub struct KeyBox;

const FOR_DEVICE: &[u8; 4] = b"HMKB";
const FOR_PHRASE: &[u8; 4] = b"HMKR";
const KEY_BOX_VERSION: u8 = 1;

impl KeyBox {
    /// Seal every key in `keys` for the device behind `to`, after checking its signature.
    pub fn for_device(keys: &Keyring, to: &SignedBoxKey) -> Result<Vec<u8>, KeyError> {
        to.verify()?;
        let ephemeral = StaticSecret::from(*random::bytes32());
        let ephemeral_public = PublicKey::from(&ephemeral).to_bytes();
        let shared = ephemeral.diffie_hellman(&PublicKey::from(to.box_key));
        // A box key of a weak point would make the shared secret guessable.
        if !shared.was_contributory() {
            return Err(KeyError::BadSignature);
        }
        let shared = Zeroizing::new(shared.to_bytes());
        let header = [
            &FOR_DEVICE[..],
            &[KEY_BOX_VERSION],
            &ephemeral_public,
            &to.box_key,
            &to.device,
        ]
        .concat();
        let key = derive(shared.as_ref(), &header, &[b"hermione/key-box/v1"]);
        Ok([&header[..], &seal(&key, &header, &keys_bytes(keys))].concat())
    }

    /// Open a box sealed for this device.
    pub fn open_for_device(
        sealed: &[u8],
        device: &DeviceKey,
        box_key: &BoxKey,
    ) -> Result<Keyring, KeyError> {
        let header_len = 4 + 1 + 32 + 32 + 32;
        if sealed.len() < header_len || &sealed[..4] != FOR_DEVICE || sealed[4] != KEY_BOX_VERSION {
            return Err(KeyError::CantOpen);
        }
        let header = &sealed[..header_len];
        let ephemeral: [u8; 32] = header[5..37].try_into().expect("32 bytes");
        if header[37..69] != box_key.public() || header[69..101] != device.id() {
            return Err(KeyError::CantOpen);
        }
        let shared = box_key.0.diffie_hellman(&PublicKey::from(ephemeral));
        if !shared.was_contributory() {
            return Err(KeyError::CantOpen);
        }
        let shared = Zeroizing::new(shared.to_bytes());
        let key = derive(shared.as_ref(), header, &[b"hermione/key-box/v1"]);
        keys_from(&unseal(&key, header, &sealed[header_len..])?)
    }

    /// Seal every key for the recovery phrase, knowing only its lock.
    pub fn for_phrase(keys: &Keyring, lock: &RecoveryLock) -> Result<Vec<u8>, KeyError> {
        let ephemeral = StaticSecret::from(*random::bytes32());
        let ephemeral_public = PublicKey::from(&ephemeral).to_bytes();
        let shared = ephemeral.diffie_hellman(&PublicKey::from(lock.box_key));
        if !shared.was_contributory() {
            return Err(KeyError::CantOpen);
        }
        let shared = Zeroizing::new(shared.to_bytes());
        let header = [
            &FOR_PHRASE[..],
            &[KEY_BOX_VERSION],
            &ephemeral_public,
            &lock.box_key,
            &lock.lookup,
        ]
        .concat();
        let key = derive(shared.as_ref(), &header, &[b"hermione/recovery-box/v1"]);
        Ok([&header[..], &seal(&key, &header, &keys_bytes(keys))].concat())
    }

    pub fn open_for_phrase(sealed: &[u8], phrase: &RecoveryPhrase) -> Result<Keyring, KeyError> {
        let header_len = 4 + 1 + 32 + 32 + 16;
        let box_key = phrase.box_key();
        if sealed.len() < header_len
            || &sealed[..4] != FOR_PHRASE
            || sealed[4] != KEY_BOX_VERSION
            || sealed[37..69] != box_key.public()
            || sealed[69..header_len] != phrase.lookup()
        {
            return Err(KeyError::CantOpen);
        }
        let header = &sealed[..header_len];
        let ephemeral: [u8; 32] = header[5..37].try_into().expect("32 bytes");
        let shared = box_key.0.diffie_hellman(&PublicKey::from(ephemeral));
        if !shared.was_contributory() {
            return Err(KeyError::CantOpen);
        }
        let shared = Zeroizing::new(shared.to_bytes());
        let key = derive(shared.as_ref(), header, &[b"hermione/recovery-box/v1"]);
        keys_from(&unseal(&key, header, &sealed[header_len..])?)
    }
}

#[cfg(test)]
mod tests {
    use super::RecoveryPhrase;

    /// The official BIP-39 English vectors for 16 bytes. If these ever change,
    /// phrases people wrote down would open nothing, so a library update must
    /// keep them.
    const VECTORS: [([u8; 16], &str); 4] = [
        ([0x00; 16], "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"),
        ([0x7f; 16], "legal winner thank year wave sausage worth useful legal winner thank yellow"),
        ([0x80; 16], "letter advice cage absurd amount doctor acoustic avoid letter advice cage above"),
        ([0xff; 16], "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong"),
    ];

    #[test]
    fn phrases_map_to_the_same_bytes_as_bip39() {
        for (entropy, words) in VECTORS {
            let parsed = RecoveryPhrase::parse(words).expect("a valid phrase");
            assert_eq!(*parsed.entropy, entropy, "{words}");
            assert_eq!(parsed.words().join(" "), words);
        }
        assert!(
            RecoveryPhrase::parse("  Zoo zoo\nzoo zoo zoo zoo zoo zoo zoo zoo zoo WRONG ").is_ok()
        );
        assert!(RecoveryPhrase::parse("zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo").is_err());
    }
}
