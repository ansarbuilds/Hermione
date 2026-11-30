//! Pairing a new device by QR code (decision 004, section 4).
//!
//! 1. A paired device makes an [`Invite`] and shows it as a QR code (or a
//!    link): the relay's address, the vault id and a one-time secret, good
//!    for five minutes. The relay never sees the secret, only a mailbox id
//!    derived from it.
//! 2. The new device scans it and leaves a sealed [`Hello`] in the mailbox:
//!    its device id, its signed box key and its name.
//! 3. Both screens show the same six-digit [`Invite::code`], computed from
//!    the secret and the new device's keys. If they match, the person
//!    confirms on the paired device; someone who only glimpsed the QR code
//!    would show a different code.
//! 4. The paired device adds the new one to the vault and leaves a sealed,
//!    signed welcome: the vault keys, boxed for the new device's box key.

use hkdf::Hkdf;
use qrcode::render::svg;
use qrcode::{EcLevel, QrCode};
use crate::random;
use sha2::Sha256;
use zeroize::Zeroizing;

use crate::envelope::{DeviceId, DeviceKey, Keyring, VaultId};
use crate::keys::{BoxKey, KeyBox, KeyError, SignedBoxKey};

/// How long an invite works, in seconds.
pub const INVITE_LIFE: u64 = 300;
const VERSION: u8 = 1;
const WELCOME_CONTEXT: &[u8] = b"hermione/welcome/v1";

#[derive(Debug, PartialEq, Eq)]
pub enum PairError {
    /// Not a Hermione pairing link, or part of it is missing.
    NotAnInvite,
    Expired,
    /// Sealed with another invite, or changed on the way.
    CantOpen,
    BadSignature,
}

impl std::fmt::Display for PairError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            PairError::NotAnInvite => "That isn't a Hermione pairing code.",
            PairError::Expired => {
                "This pairing code has expired. Show a new one on your other device."
            }
            PairError::CantOpen => "This pairing reply doesn't match the code shown.",
            PairError::BadSignature => "This pairing reply isn't signed by the device it names.",
        })
    }
}

impl std::error::Error for PairError {}

impl From<KeyError> for PairError {
    fn from(error: KeyError) -> Self {
        match error {
            KeyError::BadSignature => PairError::BadSignature,
            _ => PairError::CantOpen,
        }
    }
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub(crate) fn unhex<const N: usize>(text: &str) -> Option<[u8; N]> {
    if text.len() != N * 2 || !text.is_ascii() {
        return None;
    }
    let mut out = [0; N];
    for (index, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[index * 2..index * 2 + 2], 16).ok()?;
    }
    Some(out)
}

fn percent_encode(text: &str) -> String {
    text.bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (byte as char).to_string()
            }
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' {
            out.push(u8::from_str_radix(text.get(at + 1..at + 3)?, 16).ok()?);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// What a paired device shows so a new one can join.
pub struct Invite {
    pub relay: String,
    pub vault: VaultId,
    /// Seconds since 1970.
    pub expires: u64,
    secret: Zeroizing<[u8; 32]>,
}

/// What the new device says about itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hello {
    pub key: SignedBoxKey,
    /// The name it gave itself ("Priya's iPhone"), shown before confirming.
    pub name: String,
}

/// What the new device gets once confirmed.
pub struct Welcome {
    /// The device that let it in; check it's in the vault's device list.
    pub from: DeviceId,
    pub keys: Keyring,
}

impl Invite {
    pub fn new(relay: &str, vault: VaultId, now: u64) -> Invite {
        let mut secret = Zeroizing::new([0; 32]);
        random::fill(secret.as_mut());
        Invite {
            relay: relay.to_string(),
            vault,
            expires: now + INVITE_LIFE,
            secret,
        }
    }

    /// `hermione://pair?…`, what the QR code holds. It's a secret for five minutes.
    pub fn link(&self) -> Zeroizing<String> {
        Zeroizing::new(format!(
            "hermione://pair?v={VERSION}&vault={}&secret={}&expires={}&relay={}",
            hex(&self.vault),
            hex(self.secret.as_ref()),
            self.expires,
            percent_encode(&self.relay)
        ))
    }

    pub fn parse(link: &str) -> Result<Invite, PairError> {
        let query = link
            .trim()
            .strip_prefix("hermione://pair?")
            .ok_or(PairError::NotAnInvite)?;
        let field = |name: &str| {
            query
                .split('&')
                .find_map(|pair| pair.strip_prefix(name)?.strip_prefix('='))
        };
        if field("v") != Some("1") {
            return Err(PairError::NotAnInvite);
        }
        Ok(Invite {
            vault: field("vault")
                .and_then(unhex)
                .ok_or(PairError::NotAnInvite)?,
            secret: Zeroizing::new(
                field("secret")
                    .and_then(unhex)
                    .ok_or(PairError::NotAnInvite)?,
            ),
            expires: field("expires")
                .and_then(|value| value.parse().ok())
                .ok_or(PairError::NotAnInvite)?,
            relay: field("relay")
                .and_then(percent_decode)
                .filter(|relay| relay.starts_with("https://") || relay.starts_with("http://"))
                .ok_or(PairError::NotAnInvite)?,
        })
    }

    /// The link as a QR code, an SVG to show on screen.
    pub fn qr_svg(&self) -> String {
        QrCode::with_error_correction_level(self.link().as_bytes(), EcLevel::M)
            .expect("a pairing link fits in a QR code")
            .render::<svg::Color>()
            .min_dimensions(240, 240)
            .dark_color(svg::Color("#000000"))
            .light_color(svg::Color("#ffffff"))
            .build()
    }

    fn part(&self, label: &str, extra: &[u8]) -> Zeroizing<[u8; 32]> {
        let mut out = Zeroizing::new([0; 32]);
        Hkdf::<Sha256>::new(Some(&self.vault), self.secret.as_ref())
            .expand_multi_info(
                &[b"hermione/pair/v1/", label.as_bytes(), extra],
                out.as_mut(),
            )
            .expect("32 bytes is a valid HKDF length");
        out
    }

    /// The relay's address for this pairing. Says nothing about the secret.
    pub fn mailbox(&self) -> [u8; 16] {
        self.part("mailbox", &[])[..16]
            .try_into()
            .expect("16 of 32 bytes")
    }

    fn check_time(&self, now: u64) -> Result<(), PairError> {
        if now > self.expires {
            Err(PairError::Expired)
        } else {
            Ok(())
        }
    }

    fn aad(&self, kind: &[u8; 4]) -> Vec<u8> {
        [&kind[..], &[VERSION], &self.mailbox()].concat()
    }

    fn seal(&self, kind: &[u8; 4], plaintext: &[u8]) -> Vec<u8> {
        use chacha20poly1305::aead::{Aead, KeyInit, Payload};
        let mut nonce = [0; 24];
        random::fill(&mut nonce);
        let key = self.part("seal", kind);
        let sealed = chacha20poly1305::XChaCha20Poly1305::new_from_slice(key.as_ref()).expect("keys are 32 bytes")
            .encrypt(
                &chacha20poly1305::XNonce::try_from(&(&nonce)[..]).expect("nonces are 24 bytes"),
                Payload {
                    msg: plaintext,
                    aad: &self.aad(kind),
                },
            )
            .expect("sealing a small buffer can't fail");
        [&nonce[..], &sealed].concat()
    }

    fn unseal(&self, kind: &[u8; 4], sealed: &[u8]) -> Result<Zeroizing<Vec<u8>>, PairError> {
        use chacha20poly1305::aead::{Aead, KeyInit, Payload};
        if sealed.len() < 24 {
            return Err(PairError::CantOpen);
        }
        let key = self.part("seal", kind);
        let (nonce, body) = sealed.split_at(24);
        chacha20poly1305::XChaCha20Poly1305::new_from_slice(key.as_ref()).expect("keys are 32 bytes")
            .decrypt(
                &chacha20poly1305::XNonce::try_from(&(nonce)[..]).expect("nonces are 24 bytes"),
                Payload {
                    msg: body,
                    aad: &self.aad(kind),
                },
            )
            .map(Zeroizing::new)
            .map_err(|_| PairError::CantOpen)
    }

    /// On the new device: what to leave in the mailbox.
    pub fn hello(
        &self,
        device: &DeviceKey,
        box_key: &BoxKey,
        name: &str,
        now: u64,
    ) -> Result<Vec<u8>, PairError> {
        self.check_time(now)?;
        let key = SignedBoxKey::new(device, box_key);
        let name: String = name.chars().take(64).collect();
        Ok(self.seal(
            b"HMPH",
            &[
                &key.device[..],
                &key.box_key,
                &key.signature,
                name.as_bytes(),
            ]
            .concat(),
        ))
    }

    /// On the paired device: who is asking to join.
    pub fn open_hello(&self, sealed: &[u8], now: u64) -> Result<Hello, PairError> {
        self.check_time(now)?;
        let plain = self.unseal(b"HMPH", sealed)?;
        if plain.len() < 128 {
            return Err(PairError::CantOpen);
        }
        let key = SignedBoxKey {
            device: plain[..32].try_into().expect("32 bytes"),
            box_key: plain[32..64].try_into().expect("32 bytes"),
            signature: plain[64..128].try_into().expect("64 bytes"),
        };
        key.verify()?;
        let name = String::from_utf8(plain[128..].to_vec()).map_err(|_| PairError::CantOpen)?;
        Ok(Hello { key, name })
    }

    /// The six digits both screens show, as "123 456".
    pub fn code(&self, new_device: &SignedBoxKey) -> String {
        let part = self.part("code", &[new_device.device, new_device.box_key].concat());
        let number = u32::from_be_bytes(part[..4].try_into().expect("4 bytes")) % 1_000_000;
        format!("{:03} {:03}", number / 1000, number % 1000)
    }

    /// On the paired device, once the person confirmed the code: the vault keys for the new device.
    pub fn welcome(
        &self,
        hello: &Hello,
        from: &DeviceKey,
        keys: &Keyring,
    ) -> Result<Vec<u8>, PairError> {
        let key_box = KeyBox::for_device(keys, &hello.key)?;
        let signature = from.sign(
            &[
                WELCOME_CONTEXT,
                &self.mailbox(),
                &hello.key.device,
                &key_box,
            ]
            .concat(),
        );
        Ok(self.seal(b"HMPW", &[&from.id()[..], &signature, &key_box].concat()))
    }

    /// On the new device: the vault keys, and which device let it in.
    pub fn open_welcome(
        &self,
        sealed: &[u8],
        device: &DeviceKey,
        box_key: &BoxKey,
    ) -> Result<Welcome, PairError> {
        let plain = self.unseal(b"HMPW", sealed)?;
        if plain.len() < 96 {
            return Err(PairError::CantOpen);
        }
        let from: DeviceId = plain[..32].try_into().expect("32 bytes");
        let signature: [u8; 64] = plain[32..96].try_into().expect("64 bytes");
        let key_box = &plain[96..];
        let signer =
            ed25519_dalek::VerifyingKey::from_bytes(&from).map_err(|_| PairError::BadSignature)?;
        signer
            .verify_strict(
                &[WELCOME_CONTEXT, &self.mailbox(), &device.id(), key_box].concat(),
                &ed25519_dalek::Signature::from_bytes(&signature),
            )
            .map_err(|_| PairError::BadSignature)?;
        Ok(Welcome {
            from,
            keys: KeyBox::open_for_device(key_box, device, box_key)?,
        })
    }
}
