//! The relay end to end, with real devices, replicas and envelopes.

use std::path::Path;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use futures_util::StreamExt;
use hermione_relay::{hex, join_frames, router, Config, Relay, CREATE_CONTEXT, SESSION_CONTEXT};
use hermione_sync::envelope::{self, DeviceKey, Devices, Keyring, Sequences, VaultKey};
use hermione_sync::exchange::{self, Outbox};
use hermione_sync::Replica;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

const ISSUE: &str = "018f8000-0000-4000-8000-000000000001";
const PROJECT_DOC: &str = "project/018f1000-0000-4000-8000-000000000001";

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/core/fixtures/upgrade/v3/workspace.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

struct Api {
    relay: Arc<Relay>,
}

struct Reply {
    status: StatusCode,
    body: Vec<u8>,
    more: bool,
}

impl Reply {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or(Value::Null)
    }
}

impl Api {
    fn new(config: Config) -> Api {
        Api {
            relay: Relay::open(None, config).unwrap(),
        }
    }

    async fn call(&self, method: Method, uri: &str, token: Option<&str>, body: Body) -> Reply {
        let mut request = Request::builder().method(method).uri(uri);
        if let Some(token) = token {
            request = request.header("authorization", format!("Bearer {token}"));
        }
        let response = router(self.relay.clone())
            .oneshot(
                request
                    .header("content-type", "application/json")
                    .body(body)
                    .unwrap(),
            )
            .await
            .unwrap();
        let status = response.status();
        let more = response.headers().contains_key("x-hermione-more");
        Reply {
            status,
            more,
            body: response
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec(),
        }
    }

    async fn post(&self, uri: &str, token: Option<&str>, body: Value) -> Reply {
        self.call(Method::POST, uri, token, Body::from(body.to_string()))
            .await
    }

    async fn create(
        &self,
        vault: &envelope::VaultId,
        device: &DeviceKey,
        token: Option<&str>,
    ) -> Reply {
        let signature = device.sign(&[CREATE_CONTEXT, vault, &device.id()].concat());
        self.post("/v1/vaults", token, json!({ "vault": hex(vault), "device": hex(&device.id()), "signature": hex(&signature) })).await
    }

    async fn sign_in(
        &self,
        vault: &envelope::VaultId,
        device: &DeviceKey,
    ) -> Result<String, StatusCode> {
        let asked = self
            .post(
                &format!("/v1/vaults/{}/challenge", hex(vault)),
                None,
                json!({ "device": hex(&device.id()) }),
            )
            .await;
        if asked.status != StatusCode::OK {
            return Err(asked.status);
        }
        let challenge = asked.json()["challenge"].as_str().unwrap().to_string();
        let mut bytes = [0u8; 32];
        for (index, byte) in bytes.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&challenge[index * 2..index * 2 + 2], 16).unwrap();
        }
        let signature = device.sign(&[SESSION_CONTEXT, vault, &device.id(), &bytes].concat());
        let body = json!({ "device": hex(&device.id()), "challenge": challenge, "signature": hex(&signature) });
        let signed = self
            .post(
                &format!("/v1/vaults/{}/session", hex(vault)),
                None,
                body.clone(),
            )
            .await;
        assert_eq!(
            self.post(&format!("/v1/vaults/{}/session", hex(vault)), None, body)
                .await
                .status,
            StatusCode::UNAUTHORIZED,
            "a challenge works once"
        );
        match signed.status {
            StatusCode::OK => Ok(signed.json()["token"].as_str().unwrap().to_string()),
            status => Err(status),
        }
    }

    async fn upload(
        &self,
        vault: &envelope::VaultId,
        doc: &str,
        token: &str,
        envelopes: &[Vec<u8>],
    ) -> Reply {
        let body = join_frames(envelopes.iter().map(Vec::as_slice));
        self.call(
            Method::POST,
            &format!("/v1/vaults/{}/docs/{doc}", hex(vault)),
            Some(token),
            Body::from(body),
        )
        .await
    }

    /// Envelopes after `after`, as the relay sends them: its cursor, then a frame.
    async fn download(
        &self,
        vault: &envelope::VaultId,
        doc: &str,
        token: &str,
        after: u64,
        limit: usize,
    ) -> (Vec<(u64, Vec<u8>)>, bool) {
        let reply = self
            .call(
                Method::GET,
                &format!(
                    "/v1/vaults/{}/docs/{doc}?after={after}&limit={limit}",
                    hex(vault)
                ),
                Some(token),
                Body::empty(),
            )
            .await;
        assert_eq!(reply.status, StatusCode::OK);
        let mut out = Vec::new();
        let mut rest = &reply.body[..];
        while !rest.is_empty() {
            let cursor = u64::from_be_bytes(rest[..8].try_into().unwrap());
            let length = u32::from_be_bytes(rest[8..12].try_into().unwrap()) as usize;
            out.push((cursor, rest[12..12 + length].to_vec()));
            rest = &rest[12 + length..];
        }
        (out, reply.more)
    }
}

struct Device {
    key: DeviceKey,
    replica: Replica,
    outbox: Outbox,
}

impl Device {
    fn edit(&mut self, store: &Value, field: &str, value: Value) {
        let mut next = self.replica.projection(store);
        next["workspaces"]["hermione"]["issues"][ISSUE][field] = value;
        self.replica.commit(&next).unwrap();
    }

    fn seal(&mut self, vault: &envelope::VaultId, keys: &Keyring) -> Vec<Vec<u8>> {
        self.outbox
            .seal(&mut self.replica, vault, &self.key, keys)
            .unwrap()
    }
}

fn devices() -> (Device, Device, Value) {
    let store = fixture();
    let key_a = DeviceKey::generate();
    let key_b = DeviceKey::generate();
    let mut a = Replica::import(&key_a.id(), &store).unwrap();
    let mut b = Replica::load(&key_b.id(), &a.save()).unwrap();
    let (outbox_a, outbox_b) = (Outbox::from_snapshot(&mut a), Outbox::from_snapshot(&mut b));
    (
        Device {
            key: key_a,
            replica: a,
            outbox: outbox_a,
        },
        Device {
            key: key_b,
            replica: b,
            outbox: outbox_b,
        },
        store,
    )
}

#[tokio::test]
async fn two_devices_sync_through_the_relay() {
    let api = Api::new(Config::default());
    let (mut a, mut b, store) = devices();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));

    assert_eq!(
        api.create(&vault, &a.key, None).await.status,
        StatusCode::CREATED
    );
    assert_eq!(
        api.create(&vault, &a.key, None).await.status,
        StatusCode::CONFLICT
    );
    let token_a = api.sign_in(&vault, &a.key).await.unwrap();
    assert_eq!(
        api.sign_in(&vault, &b.key).await,
        Err(StatusCode::NOT_FOUND),
        "B isn't paired yet"
    );
    let added = api
        .post(
            &format!("/v1/vaults/{}/devices", hex(&vault)),
            Some(&token_a),
            json!({ "device": hex(&b.key.id()) }),
        )
        .await;
    assert_eq!(added.status, StatusCode::CREATED);
    let token_b = api.sign_in(&vault, &b.key).await.unwrap();

    a.edit(&store, "summary", json!("Through the relay"));
    let sent = a.seal(&vault, &keys);
    let stored = api.upload(&vault, PROJECT_DOC, &token_a, &sent).await;
    assert_eq!(
        stored.status,
        StatusCode::OK,
        "{}",
        String::from_utf8_lossy(&stored.body)
    );
    assert_eq!(stored.json()["cursor"], 1);

    let changed = api
        .call(
            Method::GET,
            &format!("/v1/vaults/{}/changes?after=0", hex(&vault)),
            Some(&token_b),
            Body::empty(),
        )
        .await
        .json();
    assert_eq!(
        changed,
        json!({ "cursor": 1, "docs": [{ "doc": PROJECT_DOC, "last": 1, "snapshot": null }] })
    );

    let (got, more) = api.download(&vault, PROJECT_DOC, &token_b, 0, 100).await;
    assert!(!more);
    let mut list = Devices::default();
    list.add(a.key.id());
    list.add(b.key.id());
    let envelopes: Vec<Vec<u8>> = got.into_iter().map(|(_, bytes)| bytes).collect();
    let received = exchange::receive(
        &mut b.replica,
        &envelopes,
        &vault,
        &list,
        &keys,
        &mut Sequences::default(),
    );
    assert_eq!(received.merged, 1);
    assert_eq!(
        b.replica.projection(&store)["workspaces"]["hermione"]["issues"][ISSUE]["summary"],
        "Through the relay"
    );

    let listed = api
        .call(
            Method::GET,
            &format!("/v1/vaults/{}/devices", hex(&vault)),
            Some(&token_b),
            Body::empty(),
        )
        .await
        .json();
    assert_eq!(listed["devices"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn the_relay_refuses_what_it_should() {
    let api = Api::new(Config {
        quota_bytes: 3000,
        ..Config::default()
    });
    let (mut a, b, store) = devices();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    api.create(&vault, &a.key, None).await;
    let token = api.sign_in(&vault, &a.key).await.unwrap();

    // A bad signature on create.
    let signature = hex(&b.key.sign(b"something else"));
    let forged = api.post("/v1/vaults", None, json!({ "vault": hex(&envelope::new_vault_id()), "device": hex(&b.key.id()), "signature": signature })).await;
    assert_eq!(forged.status, StatusCode::UNAUTHORIZED);
    // No token, or a made-up one.
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, "nope", &[]).await.status,
        StatusCode::UNAUTHORIZED
    );

    a.edit(&store, "summary", json!("one"));
    let first = a.seal(&vault, &keys);
    a.edit(&store, "summary", json!("two"));
    let second = a.seal(&vault, &keys);

    // Out of order, the wrong address, a changed byte.
    let gap = api.upload(&vault, PROJECT_DOC, &token, &second).await;
    assert_eq!(
        (gap.status, gap.json()["next"].clone()),
        (StatusCode::CONFLICT, json!(1))
    );
    assert_eq!(
        api.upload(&vault, "vault", &token, &first).await.status,
        StatusCode::BAD_REQUEST
    );
    let mut tampered = first[0].clone();
    tampered[40] ^= 1;
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token, &[tampered])
            .await
            .status,
        StatusCode::BAD_REQUEST
    );

    // The same envelope twice is fine; a different one under a used number isn't.
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token, &first).await.json()["stored"],
        json!([1])
    );
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token, &first).await.json()["stored"],
        json!([1])
    );
    let reused = envelope::seal(
        &vault,
        PROJECT_DOC,
        1,
        &a.key,
        keys.current().unwrap(),
        b"other",
    )
    .unwrap();
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token, &[reused])
            .await
            .status,
        StatusCode::CONFLICT
    );

    // Another device can't upload A's envelopes, even once paired.
    api.post(
        &format!("/v1/vaults/{}/devices", hex(&vault)),
        Some(&token),
        json!({ "device": hex(&b.key.id()) }),
    )
    .await;
    let token_b = api.sign_in(&vault, &b.key).await.unwrap();
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token_b, &second)
            .await
            .status,
        StatusCode::FORBIDDEN
    );

    // The vault fills up.
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token, &second)
            .await
            .status,
        StatusCode::OK
    );
    let mut full = StatusCode::OK;
    for word in ["three", "four", "five", "six", "seven"] {
        a.edit(&store, "summary", json!(word));
        full = api
            .upload(&vault, PROJECT_DOC, &token, &a.seal(&vault, &keys))
            .await
            .status;
        if full != StatusCode::OK {
            break;
        }
    }
    assert_eq!(full, StatusCode::INSUFFICIENT_STORAGE);
}

#[tokio::test]
async fn a_revoked_device_is_shut_out_at_once() {
    let api = Api::new(Config::default());
    let (mut a, mut b, store) = devices();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    api.create(&vault, &a.key, None).await;
    let token_a = api.sign_in(&vault, &a.key).await.unwrap();
    api.post(
        &format!("/v1/vaults/{}/devices", hex(&vault)),
        Some(&token_a),
        json!({ "device": hex(&b.key.id()) }),
    )
    .await;
    let token_b = api.sign_in(&vault, &b.key).await.unwrap();

    let revoke = api
        .call(
            Method::DELETE,
            &format!(
                "/v1/vaults/{}/devices/{}?epoch=2",
                hex(&vault),
                hex(&b.key.id())
            ),
            Some(&token_a),
            Body::empty(),
        )
        .await;
    assert_eq!(revoke.status, StatusCode::NO_CONTENT);
    b.edit(&store, "summary", json!("after revoke"));
    let sent = b.seal(&vault, &keys);
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token_b, &sent)
            .await
            .status,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        api.sign_in(&vault, &b.key).await,
        Err(StatusCode::NOT_FOUND)
    );
    let back = api
        .post(
            &format!("/v1/vaults/{}/devices", hex(&vault)),
            Some(&token_a),
            json!({ "device": hex(&b.key.id()) }),
        )
        .await;
    assert_eq!(
        back.status,
        StatusCode::CONFLICT,
        "a removed key can't be added back"
    );

    a.edit(&store, "summary", json!("still fine"));
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token_a, &a.seal(&vault, &keys))
            .await
            .status,
        StatusCode::OK
    );
}

#[tokio::test]
async fn creating_can_need_a_token_and_deleting_removes_everything() {
    let api = Api::new(Config {
        create_token: Some("letmein".into()),
        ..Config::default()
    });
    let (mut a, _b, store) = devices();
    let vault = envelope::new_vault_id();
    assert_eq!(
        api.create(&vault, &a.key, None).await.status,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        api.create(&vault, &a.key, Some("letmein")).await.status,
        StatusCode::CREATED
    );
    let token = api.sign_in(&vault, &a.key).await.unwrap();
    a.edit(&store, "summary", json!("x"));
    api.upload(
        &vault,
        PROJECT_DOC,
        &token,
        &a.seal(&vault, &Keyring::new(VaultKey::generate(1))),
    )
    .await;

    assert_eq!(
        api.call(
            Method::DELETE,
            &format!("/v1/vaults/{}", hex(&vault)),
            Some(&token),
            Body::empty()
        )
        .await
        .status,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token, &[]).await.status,
        StatusCode::UNAUTHORIZED,
        "its tokens end"
    );
    assert_eq!(
        api.sign_in(&vault, &a.key).await,
        Err(StatusCode::NOT_FOUND)
    );
}

#[tokio::test]
async fn downloads_come_in_pages() {
    let api = Api::new(Config::default());
    let (mut a, _b, store) = devices();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    api.create(&vault, &a.key, None).await;
    let token = api.sign_in(&vault, &a.key).await.unwrap();
    for points in 1..=5 {
        a.edit(&store, "storyPoints", json!(points));
        api.upload(&vault, PROJECT_DOC, &token, &a.seal(&vault, &keys))
            .await;
    }
    let (page, more) = api.download(&vault, PROJECT_DOC, &token, 0, 2).await;
    assert_eq!(
        (
            page.iter().map(|(cursor, _)| *cursor).collect::<Vec<_>>(),
            more
        ),
        (vec![1, 2], true)
    );
    let (rest, more) = api.download(&vault, PROJECT_DOC, &token, 2, 10).await;
    assert_eq!((rest.len(), more), (3, false));
}

#[tokio::test]
async fn the_watch_socket_pings_on_news() {
    let relay = Relay::open(None, Config::default()).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = router(relay.clone());
    tokio::spawn(async move { axum::serve(listener, app).await });
    let api = Api { relay };
    let (mut a, _b, store) = devices();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    api.create(&vault, &a.key, None).await;
    let token = api.sign_in(&vault, &a.key).await.unwrap();

    let (mut socket, _) = tokio_tungstenite::connect_async(format!(
        "ws://{addr}/v1/vaults/{}/watch?token={token}",
        hex(&vault)
    ))
    .await
    .unwrap();
    async fn next(
        socket: &mut (impl StreamExt<
            Item = Result<
                tokio_tungstenite::tungstenite::Message,
                tokio_tungstenite::tungstenite::Error,
            >,
        > + Unpin),
    ) -> String {
        socket
            .next()
            .await
            .unwrap()
            .unwrap()
            .into_text()
            .unwrap()
            .to_string()
    }
    assert_eq!(next(&mut socket).await, r#"{"cursor":0}"#);
    a.edit(&store, "summary", json!("ping"));
    api.upload(&vault, PROJECT_DOC, &token, &a.seal(&vault, &keys))
        .await;
    assert_eq!(
        tokio::time::timeout(std::time::Duration::from_secs(5), next(&mut socket))
            .await
            .unwrap(),
        r#"{"cursor":1}"#
    );

    let refused = tokio_tungstenite::connect_async(format!(
        "ws://{addr}/v1/vaults/{}/watch?token=wrong",
        hex(&vault)
    ))
    .await;
    assert!(refused.is_err(), "no token, no socket");
}

#[tokio::test]
async fn one_revoke_per_key_epoch() {
    let api = Api::new(Config::default());
    let (a, b, _store) = devices();
    let c = DeviceKey::generate();
    let vault = envelope::new_vault_id();
    api.create(&vault, &a.key, None).await;
    let token = api.sign_in(&vault, &a.key).await.unwrap();
    for device in [&b.key, &c] {
        api.post(
            &format!("/v1/vaults/{}/devices", hex(&vault)),
            Some(&token),
            json!({ "device": hex(&device.id()) }),
        )
        .await;
    }
    let revoke = |device: &DeviceKey, epoch: u32| {
        format!(
            "/v1/vaults/{}/devices/{}?epoch={epoch}",
            hex(&vault),
            hex(&device.id())
        )
    };

    let skipped = api
        .call(
            Method::DELETE,
            &revoke(&b.key, 3),
            Some(&token),
            Body::empty(),
        )
        .await;
    assert_eq!(
        (skipped.status, skipped.json()["epoch"].clone()),
        (StatusCode::CONFLICT, json!(1))
    );
    assert_eq!(
        api.call(
            Method::DELETE,
            &revoke(&b.key, 2),
            Some(&token),
            Body::empty()
        )
        .await
        .status,
        StatusCode::NO_CONTENT
    );
    // Another device removing at the same moment, from the same epoch, is told to catch up.
    let raced = api
        .call(Method::DELETE, &revoke(&c, 2), Some(&token), Body::empty())
        .await;
    assert_eq!(
        (raced.status, raced.json()["epoch"].clone()),
        (StatusCode::CONFLICT, json!(2))
    );
    assert_eq!(
        api.call(Method::DELETE, &revoke(&c, 3), Some(&token), Body::empty())
            .await
            .status,
        StatusCode::NO_CONTENT
    );

    let listed = api
        .call(
            Method::GET,
            &format!("/v1/vaults/{}/devices", hex(&vault)),
            Some(&token),
            Body::empty(),
        )
        .await
        .json();
    assert_eq!(listed["epoch"], 3);
    let epochs: Vec<Value> = listed["devices"]
        .as_array()
        .unwrap()
        .iter()
        .map(|device| device["revokedEpoch"].clone())
        .collect();
    assert_eq!(epochs.iter().filter(|epoch| !epoch.is_null()).count(), 2);
}

#[tokio::test]
async fn a_snapshot_lets_old_envelopes_go_and_a_device_catches_up_from_it() {
    let api = Api::new(Config::default());
    let (mut a, mut b, store) = devices();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    let mut list = Devices::default();
    list.add(a.key.id());
    list.add(b.key.id());
    api.create(&vault, &a.key, None).await;
    let token_a = api.sign_in(&vault, &a.key).await.unwrap();
    api.post(
        &format!("/v1/vaults/{}/devices", hex(&vault)),
        Some(&token_a),
        json!({ "device": hex(&b.key.id()) }),
    )
    .await;
    let token_b = api.sign_in(&vault, &b.key).await.unwrap();

    // A makes three edits, each sent on its own.
    for points in [1, 2, 3] {
        a.edit(&store, "storyPoints", json!(points));
        let sent = a.seal(&vault, &keys);
        assert_eq!(
            api.upload(&vault, PROJECT_DOC, &token_a, &sent)
                .await
                .status,
            StatusCode::OK
        );
    }
    let (held, _) = api.download(&vault, PROJECT_DOC, &token_a, 0, 100).await;
    assert_eq!(held.len(), 3);
    let through = held.last().unwrap().0;

    // A snapshot that claims more than the relay has is refused, and so is
    // one someone else signed or for another document.
    let snapshot =
        exchange::seal_snapshot(&mut a.replica, PROJECT_DOC, &vault, &a.key, &keys).unwrap();
    let put = |doc: &str, token: &str, through: u64, body: Vec<u8>| {
        let uri = format!(
            "/v1/vaults/{}/snapshots/{doc}?through={through}",
            hex(&vault)
        );
        let token = token.to_string();
        let api = &api;
        async move {
            api.call(Method::PUT, &uri, Some(&token), Body::from(body))
                .await
        }
    };
    assert_eq!(
        put(PROJECT_DOC, &token_a, through + 5, snapshot.clone())
            .await
            .status,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put(PROJECT_DOC, &token_b, through, snapshot.clone())
            .await
            .status,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        put("vault", &token_a, through, snapshot.clone())
            .await
            .status,
        StatusCode::BAD_REQUEST
    );
    let stored = put(PROJECT_DOC, &token_a, through, snapshot.clone()).await;
    assert_eq!(stored.status, StatusCode::OK);
    assert_eq!(stored.json()["dropped"], json!(3));
    assert_eq!(
        put(PROJECT_DOC, &token_a, through, snapshot.clone())
            .await
            .status,
        StatusCode::CONFLICT,
        "not older or the same again"
    );
    let (held, _) = api.download(&vault, PROJECT_DOC, &token_a, 0, 100).await;
    assert!(held.is_empty(), "the envelopes went");

    // A carries on numbering where it was, and resending a dropped one is harmless.
    a.edit(&store, "summary", json!("After the snapshot"));
    let later = a.seal(&vault, &keys);
    assert_eq!(
        api.upload(&vault, PROJECT_DOC, &token_a, &later)
            .await
            .status,
        StatusCode::OK
    );

    // B was away the whole time: the feed points it at the snapshot first.
    let feed = api
        .call(
            Method::GET,
            &format!("/v1/vaults/{}/changes?after=0", hex(&vault)),
            Some(&token_b),
            Body::empty(),
        )
        .await
        .json();
    let entry = feed["docs"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["doc"] == PROJECT_DOC)
        .unwrap()
        .clone();
    assert_eq!(entry["snapshot"], json!(through));
    let got = api
        .call(
            Method::GET,
            &format!("/v1/vaults/{}/snapshots/{PROJECT_DOC}", hex(&vault)),
            Some(&token_b),
            Body::empty(),
        )
        .await;
    assert_eq!(got.status, StatusCode::OK);
    let doc = exchange::open_snapshot(&mut b.replica, &got.body, &vault, &list, &keys).unwrap();
    assert_eq!(doc, PROJECT_DOC);
    let (rest, _) = api
        .download(&vault, PROJECT_DOC, &token_b, through, 100)
        .await;
    assert_eq!(rest.len(), 1);
    let mut seen = Sequences::default();
    let received = exchange::receive(
        &mut b.replica,
        &[rest[0].1.clone()],
        &vault,
        &list,
        &keys,
        &mut seen,
    );
    assert!(received.refused.is_empty());
    assert_eq!(b.replica.projection(&store), a.replica.projection(&store));
    assert_eq!(
        b.replica.projection(&store)["workspaces"]["hermione"]["issues"][ISSUE]["storyPoints"],
        json!(3)
    );

    // No snapshot yet for other documents.
    assert_eq!(
        api.call(
            Method::GET,
            &format!("/v1/vaults/{}/snapshots/vault", hex(&vault)),
            Some(&token_b),
            Body::empty(),
        )
        .await
        .status,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn attachments_go_up_in_parts_and_come_down_when_opened() {
    let api = Api::new(Config::default());
    let (a, b, _) = devices();
    let vault = envelope::new_vault_id();
    let keys = Keyring::new(VaultKey::generate(1));
    let mut list = Devices::default();
    list.add(a.key.id());
    list.add(b.key.id());
    api.create(&vault, &a.key, None).await;
    let token_a = api.sign_in(&vault, &a.key).await.unwrap();
    api.post(
        &format!("/v1/vaults/{}/devices", hex(&vault)),
        Some(&token_a),
        json!({ "device": hex(&b.key.id()) }),
    )
    .await;
    let token_b = api.sign_in(&vault, &b.key).await.unwrap();

    let file = b"a screenshot, say".repeat(1000);
    let (name, parts) = hermione_sync::blobs::seal_blob(&vault, &keys, &a.key, &file).unwrap();
    let uri = |part: usize| format!("/v1/vaults/{}/blobs/{name}/{part}", hex(&vault));
    let put = |part: usize, token: &str, body: Vec<u8>| {
        let (uri, token, api) = (uri(part), token.to_string(), &api);
        async move {
            api.call(Method::PUT, &uri, Some(&token), Body::from(body))
                .await
        }
    };
    assert_eq!(
        put(2, &token_a, parts[0].clone()).await.status,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put(1, &token_b, parts[0].clone()).await.status,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        put(1, &token_a, parts[0].clone()).await.status,
        StatusCode::CREATED
    );
    assert_eq!(
        put(1, &token_a, parts[0].clone()).await.status,
        StatusCode::OK,
        "again is fine"
    );

    let got = api
        .call(Method::GET, &uri(1), Some(&token_b), Body::empty())
        .await;
    assert_eq!(got.status, StatusCode::OK);
    let opened = hermione_sync::blobs::open_blob(&name, &[got.body], &vault, &list, &keys).unwrap();
    assert_eq!(opened, file);
    assert_eq!(
        api.call(Method::GET, &uri(2), Some(&token_b), Body::empty())
            .await
            .status,
        StatusCode::NOT_FOUND
    );
}
