//! Key boxes, the recovery copy and pairing mailboxes (decision 004, section 4).
//!
//! All of it is sealed before it gets here; the relay only decides who may
//! leave and take each piece.

use std::time::Instant;

use axum::body::Bytes;
use axum::extract::{Path as UrlPath, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use ed25519_dalek::VerifyingKey;
use hermione_sync::envelope::{DeviceId, VaultId};
use rand_core::{OsRng, RngCore};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::json;

use crate::{
    bearer, box_key, hex, insert_device, now, signed_by, unhex, Fail, Mailbox, Shared,
    CHALLENGE_LIFE, MAILBOX_LIFE, MAX_MAILBOXES, MAX_SMALL, RECOVERY_CONTEXT,
};

fn octets(body: Vec<u8>) -> Response {
    let mut response = body.into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    response
}

fn check_size(body: &[u8]) -> Result<(), Fail> {
    if body.is_empty() || body.len() > MAX_SMALL {
        return Err(Fail::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "This is at most 16 KiB.",
        ));
    }
    Ok(())
}

/// A key box is for one device: any paired device may leave it (after a new
/// key epoch, say), and only that device may take it.
pub(crate) async fn put_key_box(
    State(relay): Shared,
    UrlPath((vault, device)): UrlPath<(String, String)>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let device: DeviceId = unhex(&device, "device id")?;
    check_size(&body)?;
    if !relay.active_devices(&vault)?.contains(&device) {
        return Err(Fail::new(
            StatusCode::NOT_FOUND,
            "That device isn't in this vault.",
        ));
    }
    relay
        .db()
        .execute(
            "INSERT INTO key_boxes (vault, device, body, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (vault, device) DO UPDATE SET body = ?3, at = ?4",
            params![&vault[..], &device[..], &body[..], now()],
        )
        .map_err(Fail::db)?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn get_key_box(
    State(relay): Shared,
    UrlPath((vault, device)): UrlPath<(String, String)>,
    headers: HeaderMap,
) -> Result<Response, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    let session = relay.session(bearer(&headers), &vault)?;
    let device: DeviceId = unhex(&device, "device id")?;
    if device != session.device {
        return Err(Fail::new(
            StatusCode::FORBIDDEN,
            "A device can only fetch its own key box.",
        ));
    }
    let body: Option<Vec<u8>> = relay
        .db()
        .query_row(
            "SELECT body FROM key_boxes WHERE vault = ?1 AND device = ?2",
            params![&vault[..], &device[..]],
            |row| row.get(0),
        )
        .optional()
        .map_err(Fail::db)?;
    Ok(octets(body.ok_or_else(|| {
        Fail::new(StatusCode::NOT_FOUND, "No key box for this device yet.")
    })?))
}

#[derive(Deserialize)]
pub(crate) struct PutRecovery {
    lookup: String,
    access: String,
    #[serde(rename = "box")]
    sealed: String,
}

fn unhex_vec(text: &str, what: &str) -> Result<Vec<u8>, Fail> {
    let bad = || {
        Fail::new(
            StatusCode::BAD_REQUEST,
            &format!("The {what} should be hex, at most 16 KiB."),
        )
    };
    if !text.len().is_multiple_of(2) || text.len() > MAX_SMALL * 2 || !text.is_ascii() {
        return Err(bad());
    }
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&text[at..at + 2], 16).map_err(|_| bad()))
        .collect()
}

/// The vault keys sealed for the recovery phrase, filed under the phrase's
/// lookup with the public half of its access key. One per vault: a new phrase
/// or a new key epoch replaces it.
pub(crate) async fn put_recovery(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    headers: HeaderMap,
    Json(body): Json<PutRecovery>,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let lookup: [u8; 16] = unhex(&body.lookup, "lookup")?;
    let access: DeviceId = unhex(&body.access, "access key")?;
    VerifyingKey::from_bytes(&access)
        .map_err(|_| Fail::new(StatusCode::BAD_REQUEST, "That isn't an access key."))?;
    let sealed = unhex_vec(&body.sealed, "box")?;
    check_size(&sealed)?;
    let mut db = relay.db();
    let tx = db.transaction().map_err(Fail::db)?;
    tx.execute(
        "DELETE FROM recovery WHERE vault = ?1 OR lookup = ?2",
        params![&vault[..], &lookup[..]],
    )
    .map_err(Fail::db)?;
    tx.execute(
        "INSERT INTO recovery (lookup, vault, access, body, at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![&lookup[..], &vault[..], &access[..], sealed, now()],
    )
    .map_err(Fail::db)?;
    tx.commit().map_err(Fail::db)?;
    Ok(StatusCode::NO_CONTENT)
}

fn not_stored() -> Fail {
    Fail::new(
        StatusCode::NOT_FOUND,
        "Nothing is stored for that phrase on this relay.",
    )
}

pub(crate) async fn recovery_challenge(
    State(relay): Shared,
    UrlPath(lookup): UrlPath<String>,
) -> Result<impl IntoResponse, Fail> {
    let lookup: [u8; 16] = unhex(&lookup, "lookup")?;
    let known: Option<i64> = relay
        .db()
        .query_row(
            "SELECT 1 FROM recovery WHERE lookup = ?1",
            [&lookup[..]],
            |row| row.get(0),
        )
        .optional()
        .map_err(Fail::db)?;
    known.ok_or_else(not_stored)?;
    let mut challenge = [0; 32];
    OsRng.fill_bytes(&mut challenge);
    let mut challenges = relay
        .recovery_challenges
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    challenges.retain(|_, (_, until)| *until > Instant::now());
    challenges.insert(challenge, (lookup, Instant::now() + CHALLENGE_LIFE));
    Ok(Json(
        json!({ "challenge": hex(&challenge), "expiresIn": CHALLENGE_LIFE.as_secs() }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenRecovery {
    challenge: String,
    signature: String,
    device: String,
    box_key: String,
    box_signature: String,
}

/// Someone holding the phrase signs the challenge with its access key. They
/// get the sealed copy and the vault id, and their new device joins the vault.
pub(crate) async fn recovery_open(
    State(relay): Shared,
    UrlPath(lookup): UrlPath<String>,
    Json(body): Json<OpenRecovery>,
) -> Result<impl IntoResponse, Fail> {
    let lookup: [u8; 16] = unhex(&lookup, "lookup")?;
    let challenge: [u8; 32] = unhex(&body.challenge, "challenge")?;
    let device: DeviceId = unhex(&body.device, "device id")?;
    let pending = relay
        .recovery_challenges
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&challenge);
    match pending {
        Some((for_lookup, until)) if for_lookup == lookup && until > Instant::now() => {}
        _ => {
            return Err(Fail::new(
                StatusCode::UNAUTHORIZED,
                "That challenge expired or was already used. Ask for a new one.",
            ))
        }
    }
    let boxed = box_key(&device, &Some(body.box_key), &Some(body.box_signature))?;
    let (vault, access, sealed): (Vec<u8>, Vec<u8>, Vec<u8>) = relay
        .db()
        .query_row(
            "SELECT vault, access, body FROM recovery WHERE lookup = ?1",
            [&lookup[..]],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(Fail::db)?
        .ok_or_else(not_stored)?;
    let damaged = || {
        Fail::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "A stored recovery copy is damaged.",
        )
    };
    let access: DeviceId = access.try_into().map_err(|_| damaged())?;
    signed_by(
        &access,
        &[RECOVERY_CONTEXT, &lookup, &challenge, &device],
        &body.signature,
    )?;
    let vault: VaultId = vault.try_into().map_err(|_| damaged())?;
    insert_device(&relay.db(), &vault, &device, boxed.as_ref())?;
    Ok(Json(json!({ "vault": hex(&vault), "box": hex(&sealed) })))
}

#[derive(Deserialize)]
pub(crate) struct OpenMailbox {
    mailbox: String,
}

/// A paired device opens a mailbox for the invite it's showing.
pub(crate) async fn open_mailbox(
    State(relay): Shared,
    UrlPath(vault): UrlPath<String>,
    headers: HeaderMap,
    Json(body): Json<OpenMailbox>,
) -> Result<impl IntoResponse, Fail> {
    let vault: VaultId = unhex(&vault, "vault id")?;
    relay.session(bearer(&headers), &vault)?;
    let mailbox: [u8; 16] = unhex(&body.mailbox, "mailbox")?;
    let mut mailboxes = relay
        .mailboxes
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    mailboxes.retain(|_, open| open.until > Instant::now());
    if mailboxes.len() >= MAX_MAILBOXES {
        return Err(Fail::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "Too many pairings are open right now. Try again in a few minutes.",
        ));
    }
    if mailboxes.contains_key(&mailbox) {
        return Err(Fail::new(
            StatusCode::CONFLICT,
            "That mailbox is already open.",
        ));
    }
    mailboxes.insert(
        mailbox,
        Mailbox {
            vault,
            until: Instant::now() + MAILBOX_LIFE,
            hello: None,
            welcome: None,
        },
    );
    Ok(StatusCode::CREATED)
}

/// True for the hello, false for the welcome.
fn slot(name: &str) -> Result<bool, Fail> {
    match name {
        "hello" => Ok(true),
        "welcome" => Ok(false),
        _ => Err(Fail::new(
            StatusCode::NOT_FOUND,
            "A mailbox has a hello and a welcome.",
        )),
    }
}

fn expired() -> Fail {
    Fail::new(
        StatusCode::NOT_FOUND,
        "This pairing has expired. Show a new code.",
    )
}

/// The new device leaves its hello with no account (it has none yet); the
/// welcome must come from a device of the vault that opened the mailbox.
/// Each is written once.
pub(crate) async fn put_mailbox(
    State(relay): Shared,
    UrlPath((mailbox, name)): UrlPath<(String, String)>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, Fail> {
    let mailbox: [u8; 16] = unhex(&mailbox, "mailbox")?;
    let is_hello = slot(&name)?;
    check_size(&body)?;
    let vault = {
        let mailboxes = relay
            .mailboxes
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        mailboxes
            .get(&mailbox)
            .filter(|open| open.until > Instant::now())
            .ok_or_else(expired)?
            .vault
    };
    if !is_hello {
        relay.session(bearer(&headers), &vault)?;
    }
    let mut mailboxes = relay
        .mailboxes
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let open = mailboxes.get_mut(&mailbox).ok_or_else(expired)?;
    let place = if is_hello {
        &mut open.hello
    } else {
        &mut open.welcome
    };
    if place.is_some() {
        return Err(Fail::new(
            StatusCode::CONFLICT,
            "Someone already answered this pairing code. Show a new one.",
        ));
    }
    *place = Some(body.to_vec());
    Ok(StatusCode::CREATED)
}

/// Either side checks for the other's message: 204 while it hasn't come.
/// Both are sealed with the invite's secret.
pub(crate) async fn get_mailbox(
    State(relay): Shared,
    UrlPath((mailbox, name)): UrlPath<(String, String)>,
) -> Result<Response, Fail> {
    let mailbox: [u8; 16] = unhex(&mailbox, "mailbox")?;
    let is_hello = slot(&name)?;
    let mailboxes = relay
        .mailboxes
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let open = mailboxes
        .get(&mailbox)
        .filter(|open| open.until > Instant::now())
        .ok_or_else(expired)?;
    Ok(match if is_hello { &open.hello } else { &open.welcome } {
        Some(body) => octets(body.clone()),
        None => StatusCode::NO_CONTENT.into_response(),
    })
}
