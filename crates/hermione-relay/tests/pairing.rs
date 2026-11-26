//! Pairing a device and recovering with the phrase, through the relay.

use std::sync::Arc;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use hermione_relay::{
    hex, router, Config, Relay, CREATE_CONTEXT, RECOVERY_CONTEXT, SESSION_CONTEXT,
};
use hermione_sync::envelope::{self, DeviceKey, Keyring, VaultKey};
use hermione_sync::keys::{BoxKey, KeyBox, RecoveryPhrase, SignedBoxKey};
use hermione_sync::pairing::Invite;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

const NOW: u64 = 1_800_000_000;

struct Api(Arc<Relay>);

impl Api {
    async fn call(
        &self,
        method: Method,
        uri: &str,
        token: Option<&str>,
        body: Body,
    ) -> (StatusCode, Vec<u8>) {
        let mut request = Request::builder()
            .method(method)
            .uri(uri)
            .header("content-type", "application/json");
        if let Some(token) = token {
            request = request.header("authorization", format!("Bearer {token}"));
        }
        let response = router(self.0.clone())
            .oneshot(request.body(body).unwrap())
            .await
            .unwrap();
        (
            response.status(),
            response
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec(),
        )
    }

    async fn json(
        &self,
        method: Method,
        uri: &str,
        token: Option<&str>,
        body: Value,
    ) -> (StatusCode, Value) {
        let (status, bytes) = self
            .call(method, uri, token, Body::from(body.to_string()))
            .await;
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    async fn sign_in(&self, vault: &[u8; 16], device: &DeviceKey) -> String {
        let (_, asked) = self
            .json(
                Method::POST,
                &format!("/v1/vaults/{}/challenge", hex(vault)),
                None,
                json!({ "device": hex(&device.id()) }),
            )
            .await;
        let challenge = asked["challenge"]
            .as_str()
            .expect("a challenge")
            .to_string();
        let signature =
            device.sign(&[SESSION_CONTEXT, vault, &device.id(), &unhex(&challenge)].concat());
        let (status, signed) =
            self.json(Method::POST, &format!("/v1/vaults/{}/session", hex(vault)), None, json!({ "device": hex(&device.id()), "challenge": challenge, "signature": hex(&signature) })).await;
        assert_eq!(status, StatusCode::OK);
        signed["token"].as_str().unwrap().to_string()
    }
}

fn unhex(text: &str) -> Vec<u8> {
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&text[at..at + 2], 16).unwrap())
        .collect()
}

/// A vault on a fresh relay, created by its first device with its box key.
async fn first_device() -> (Api, [u8; 16], DeviceKey, String, Keyring) {
    let api = Api(Relay::open(None, Config::default()).unwrap());
    let vault = envelope::new_vault_id();
    let (device, box_key) = (DeviceKey::generate(), BoxKey::generate());
    let signed = SignedBoxKey::new(&device, &box_key);
    let body = json!({
        "vault": hex(&vault), "device": hex(&device.id()),
        "signature": hex(&device.sign(&[CREATE_CONTEXT, &vault, &device.id()].concat())),
        "boxKey": hex(&signed.box_key), "boxSignature": hex(&signed.signature),
    });
    assert_eq!(
        api.json(Method::POST, "/v1/vaults", None, body).await.0,
        StatusCode::CREATED
    );
    let token = api.sign_in(&vault, &device).await;
    (
        api,
        vault,
        device,
        token,
        Keyring::new(VaultKey::generate(1)),
    )
}

#[tokio::test]
async fn a_new_device_pairs_by_qr_code() {
    let (api, vault, paired, token, keys) = first_device().await;

    // The paired device shows an invite and opens its mailbox.
    let invite = Invite::new("https://relay.example.com", vault, NOW);
    let mailbox = hex(&invite.mailbox());
    assert_eq!(
        api.json(
            Method::POST,
            &format!("/v1/vaults/{}/pairing", hex(&vault)),
            Some(&token),
            json!({ "mailbox": mailbox })
        )
        .await
        .0,
        StatusCode::CREATED
    );
    assert_eq!(
        api.call(
            Method::GET,
            &format!("/v1/pairing/{mailbox}/hello"),
            None,
            Body::empty()
        )
        .await
        .0,
        StatusCode::NO_CONTENT,
        "nothing yet"
    );

    // The new device scans it and says hello, with no account.
    let scanned = Invite::parse(&invite.link()).unwrap();
    let (new_device, new_box) = (DeviceKey::generate(), BoxKey::generate());
    let hello = scanned
        .hello(&new_device, &new_box, "Test iPhone", NOW)
        .unwrap();
    assert_eq!(
        api.call(
            Method::PUT,
            &format!("/v1/pairing/{mailbox}/hello"),
            None,
            Body::from(hello.clone())
        )
        .await
        .0,
        StatusCode::CREATED
    );
    assert_eq!(
        api.call(
            Method::PUT,
            &format!("/v1/pairing/{mailbox}/hello"),
            None,
            Body::from(hello)
        )
        .await
        .0,
        StatusCode::CONFLICT,
        "answered once"
    );

    // The paired device reads it, both show the code, and the person confirms.
    let (_, sealed) = api
        .call(
            Method::GET,
            &format!("/v1/pairing/{mailbox}/hello"),
            None,
            Body::empty(),
        )
        .await;
    let asking = invite.open_hello(&sealed, NOW).unwrap();
    assert_eq!(
        invite.code(&asking.key),
        scanned.code(&SignedBoxKey::new(&new_device, &new_box))
    );
    let add = json!({ "device": hex(&asking.key.device), "boxKey": hex(&asking.key.box_key), "boxSignature": hex(&asking.key.signature) });
    assert_eq!(
        api.json(
            Method::POST,
            &format!("/v1/vaults/{}/devices", hex(&vault)),
            Some(&token),
            add
        )
        .await
        .0,
        StatusCode::CREATED
    );
    let welcome = invite.welcome(&asking, &paired, &keys).unwrap();
    assert_eq!(
        api.call(
            Method::PUT,
            &format!("/v1/pairing/{mailbox}/welcome"),
            None,
            Body::from(welcome.clone())
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED,
        "only the vault's devices welcome"
    );
    assert_eq!(
        api.call(
            Method::PUT,
            &format!("/v1/pairing/{mailbox}/welcome"),
            Some(&token),
            Body::from(welcome)
        )
        .await
        .0,
        StatusCode::CREATED
    );

    // The new device takes the keys, signs in and checks who let it in.
    let (_, sealed) = api
        .call(
            Method::GET,
            &format!("/v1/pairing/{mailbox}/welcome"),
            None,
            Body::empty(),
        )
        .await;
    let joined = scanned
        .open_welcome(&sealed, &new_device, &new_box)
        .unwrap();
    assert_eq!(
        joined.keys.current().unwrap().secret(),
        keys.current().unwrap().secret()
    );
    let new_token = api.sign_in(&vault, &new_device).await;
    let (_, list) = api
        .json(
            Method::GET,
            &format!("/v1/vaults/{}/devices", hex(&vault)),
            Some(&new_token),
            Value::Null,
        )
        .await;
    let listed: Vec<&str> = list["devices"]
        .as_array()
        .unwrap()
        .iter()
        .map(|device| device["device"].as_str().unwrap())
        .collect();
    assert!(listed.contains(&hex(&joined.from).as_str()));
    let me = list["devices"]
        .as_array()
        .unwrap()
        .iter()
        .find(|device| device["device"] == hex(&new_device.id()))
        .unwrap();
    assert_eq!(me["boxKey"], hex(&new_box.public()));
}

#[tokio::test]
async fn key_boxes_are_for_their_device_only() {
    let (api, vault, first, token, keys) = first_device().await;
    let (other, other_box) = (DeviceKey::generate(), BoxKey::generate());
    let signed = SignedBoxKey::new(&other, &other_box);
    let add = json!({ "device": hex(&other.id()), "boxKey": hex(&signed.box_key), "boxSignature": hex(&signed.signature) });
    api.json(
        Method::POST,
        &format!("/v1/vaults/{}/devices", hex(&vault)),
        Some(&token),
        add,
    )
    .await;
    let other_token = api.sign_in(&vault, &other).await;

    let uri = format!(
        "/v1/vaults/{}/devices/{}/keys",
        hex(&vault),
        hex(&other.id())
    );
    let sealed = KeyBox::for_device(&keys, &signed).unwrap();
    assert_eq!(
        api.call(Method::PUT, &uri, Some(&token), Body::from(sealed))
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        api.call(Method::GET, &uri, Some(&token), Body::empty())
            .await
            .0,
        StatusCode::FORBIDDEN,
        "not the first device's to take"
    );
    let (status, got) = api
        .call(Method::GET, &uri, Some(&other_token), Body::empty())
        .await;
    assert_eq!(status, StatusCode::OK);
    assert!(KeyBox::open_for_device(&got, &other, &other_box).is_ok());

    // A box key that isn't signed by its device is refused.
    let mut forged = signed.clone();
    forged.box_key = BoxKey::generate().public();
    let add = json!({ "device": hex(&first.id()), "boxKey": hex(&forged.box_key), "boxSignature": hex(&forged.signature) });
    assert_eq!(
        api.json(
            Method::POST,
            &format!("/v1/vaults/{}/devices", hex(&vault)),
            Some(&token),
            add
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn the_phrase_brings_a_new_device_in() {
    let (api, vault, _first, token, keys) = first_device().await;
    let phrase = RecoveryPhrase::generate();
    let put = json!({ "lookup": hex(&phrase.lookup()), "access": hex(&phrase.access_key().id()), "box": hex(&KeyBox::for_phrase(&keys, &phrase.lock()).unwrap()) });
    assert_eq!(
        api.json(
            Method::PUT,
            &format!("/v1/vaults/{}/recovery", hex(&vault)),
            Some(&token),
            put
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );

    // Every device lost: a new one types the 12 words.
    let typed = RecoveryPhrase::parse(&phrase.words().join(" ")).unwrap();
    let (device, box_key) = (DeviceKey::generate(), BoxKey::generate());
    let signed = SignedBoxKey::new(&device, &box_key);
    let lookup = hex(&typed.lookup());
    let ask = || async {
        api.json(
            Method::POST,
            &format!("/v1/recovery/{lookup}/challenge"),
            None,
            Value::Null,
        )
        .await
        .1["challenge"]
            .as_str()
            .unwrap()
            .to_string()
    };
    let open = |challenge: String, signer: &DeviceKey| {
        let signature = signer.sign(
            &[
                RECOVERY_CONTEXT,
                &typed.lookup(),
                &unhex(&challenge),
                &device.id(),
            ]
            .concat(),
        );
        json!({ "challenge": challenge, "signature": hex(&signature), "device": hex(&device.id()), "boxKey": hex(&signed.box_key), "boxSignature": hex(&signed.signature) })
    };

    // Signed by anything but the phrase's access key: refused, and the challenge is spent.
    let challenge = ask().await;
    let wrong = open(challenge.clone(), &DeviceKey::generate());
    assert_eq!(
        api.json(
            Method::POST,
            &format!("/v1/recovery/{lookup}/open"),
            None,
            wrong
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    let reused = open(challenge, &typed.access_key());
    assert_eq!(
        api.json(
            Method::POST,
            &format!("/v1/recovery/{lookup}/open"),
            None,
            reused
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );

    let (status, opened) = api
        .json(
            Method::POST,
            &format!("/v1/recovery/{lookup}/open"),
            None,
            open(ask().await, &typed.access_key()),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(opened["vault"], hex(&vault));
    let recovered =
        KeyBox::open_for_phrase(&unhex(opened["box"].as_str().unwrap()), &typed).unwrap();
    assert_eq!(
        recovered.current().unwrap().secret(),
        keys.current().unwrap().secret()
    );
    api.sign_in(&vault, &device).await;

    // A phrase the relay doesn't know gets nothing.
    let unknown = hex(&RecoveryPhrase::generate().lookup());
    assert_eq!(
        api.json(
            Method::POST,
            &format!("/v1/recovery/{unknown}/challenge"),
            None,
            Value::Null
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn mailboxes_need_opening_by_the_vault() {
    let (api, vault, _first, _token, _keys) = first_device().await;
    let invite = Invite::new("https://relay.example.com", vault, NOW);
    let mailbox = hex(&invite.mailbox());
    assert_eq!(
        api.call(
            Method::PUT,
            &format!("/v1/pairing/{mailbox}/hello"),
            None,
            Body::from(vec![1u8; 10])
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        api.json(
            Method::POST,
            &format!("/v1/vaults/{}/pairing", hex(&vault)),
            None,
            json!({ "mailbox": mailbox })
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        api.call(
            Method::GET,
            &format!("/v1/pairing/{mailbox}/other"),
            None,
            Body::empty()
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
}
