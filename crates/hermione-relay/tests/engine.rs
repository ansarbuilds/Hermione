//! E13: the sync engine against a real relay, the way the app uses it.

use std::path::Path;
use std::sync::Arc;

use axum::body::Body;
use axum::http::Request;
use hermione_relay::{router, Config, Relay};
use hermione_sync::engine::{self, Engine, EngineError, Joining, Reply, Secrets, Transport};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

const ISSUE: &str = "018f8000-0000-4000-8000-000000000001";

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/core/fixtures/upgrade/v3/workspace.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

/// The relay's router, called from plain threads the way the app's engine runs.
struct Local {
    relay: Arc<Relay>,
    runtime: tokio::runtime::Runtime,
}

impl Transport for Local {
    fn call(
        &self,
        method: &str,
        path: &str,
        token: Option<&str>,
        body: Vec<u8>,
    ) -> Result<Reply, String> {
        let mut request = Request::builder()
            .method(method)
            .uri(path)
            .header("content-type", "application/json");
        if let Some(token) = token {
            request = request.header("authorization", format!("Bearer {token}"));
        }
        let request = request.body(Body::from(body)).unwrap();
        self.runtime.block_on(async {
            let response = router(self.relay.clone()).oneshot(request).await.unwrap();
            let status = response.status().as_u16();
            let headers = response
                .headers()
                .iter()
                .map(|(name, value)| {
                    (
                        name.as_str().to_string(),
                        value.to_str().unwrap_or("").to_string(),
                    )
                })
                .collect();
            let body = response
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec();
            Ok(Reply {
                status,
                body,
                headers,
            })
        })
    }
}

/// Fails every call, like a laptop on a plane.
struct Offline;

impl Transport for Offline {
    fn call(&self, _: &str, _: &str, _: Option<&str>, _: Vec<u8>) -> Result<Reply, String> {
        Err("no network".into())
    }
}

fn summary(store: &Value) -> Value {
    store["workspaces"]["hermione"]["issues"][ISSUE]["summary"].clone()
}

fn edit(store: &Value, summary: &str) -> Value {
    let mut next = store.clone();
    next["workspaces"]["hermione"]["issues"][ISSUE]["summary"] = json!(summary);
    next
}

/// What a device's file holds after a sync: the new store if there was one.
fn apply(file: &mut Value, synced: engine::Synced, engine: &mut Engine) {
    if let Some(store) = synced.store {
        engine.written(&store);
        *file = store;
    }
}

#[test]
fn create_pair_sync_recover_and_remove() {
    let net = Local {
        relay: Relay::open(None, Config::default()).unwrap(),
        runtime: tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap(),
    };
    let relay = "https://relay.test";

    // The Mac turns sync on for its data.
    let mut mac_file = fixture();
    let (mut mac, phrase) = Engine::create(&net, relay, "Test Mac", &mac_file, None).unwrap();
    assert_eq!(phrase.words().len(), 12);
    assert!(mac.has_recovery());
    mac_file = edit(&mac_file, "Changed on the Mac");
    let synced = mac.sync(&net, &mac_file).unwrap();
    assert_eq!(synced.sent, 1);
    // The first sync tidies the file once (the fixture lists some watchers twice).
    apply(&mut mac_file, synced, &mut mac);
    let synced = mac.sync(&net, &mac_file).unwrap();
    assert!(synced.store.is_none(), "nothing new from elsewhere");

    // Offline: the change waits, nothing breaks.
    assert!(matches!(
        mac.sync(&Offline, &mac_file),
        Err(EngineError::Offline(_))
    ));

    // The iPad pairs by code. Its own file had other things in it; the vault's replace them.
    let (link, qr, _) = mac.invite(&net).unwrap();
    assert!(qr.starts_with("<svg") || qr.starts_with("<?xml"));
    assert!(mac.invite_answer(&net).unwrap().is_none(), "nothing yet");
    let joining = Joining::start(&net, &link, "Test iPad").unwrap();
    let (name, code) = mac.invite_answer(&net).unwrap().unwrap();
    assert_eq!(
        (name.as_str(), code.as_str()),
        ("Test iPad", joining.code.as_str())
    );
    let synced = mac.invite_confirm(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let Ok(mut ipad) = joining.finish(&net).unwrap() else {
        panic!("welcomed")
    };
    let mut ipad_file = edit(&fixture(), "The iPad's own old data");
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    assert_eq!(summary(&ipad_file), json!("Changed on the Mac"));
    assert_eq!(ipad_file["workspaces"], mac_file["workspaces"]);

    // Both ways.
    ipad_file = edit(&ipad_file, "Changed on the iPad");
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    let synced = mac.sync(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    assert_eq!(summary(&mac_file), json!("Changed on the iPad"));

    // A save in the app that read the file just before sync wrote it puts the
    // old contents back with its own edit. Neither side's change is lost.
    ipad_file = edit(&ipad_file, "From the iPad, again");
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    let before = mac_file.clone();
    let synced = mac.sync(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    assert_eq!(summary(&mac_file), json!("From the iPad, again"));
    let mut stale = before.clone();
    stale["workspaces"]["hermione"]["issues"][ISSUE]["priority"] = json!("highest");
    stale["revision"] = json!(before["revision"].as_i64().unwrap() + 1);
    assert_eq!(
        stale["revision"], mac_file["revision"],
        "the same revision sync wrote"
    );
    mac_file = stale;
    let synced = mac.sync(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    assert_eq!(
        summary(&mac_file),
        json!("From the iPad, again"),
        "sync's change survives"
    );
    assert_eq!(
        mac_file["workspaces"]["hermione"]["issues"][ISSUE]["priority"],
        json!("highest"),
        "and so does the edit"
    );
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    assert_eq!(
        ipad_file["workspaces"]["hermione"]["issues"][ISSUE]["priority"],
        json!("highest")
    );

    // The Mac restarts: its state, documents and keychain blob bring it back.
    let state = mac.state();
    let (documents, log) = mac.documents();
    let secrets = Secrets::from_bytes(&mac.secrets().to_bytes()).unwrap();
    let mut mac = Engine::load(&state, &documents, &log, secrets).unwrap();
    let again = mac.sync(&net, &mac_file).unwrap();
    assert_eq!(
        (again.sent, again.store.is_none()),
        (0, true),
        "nothing resent, nothing new"
    );

    // A third device joins with only the phrase.
    let words = phrase.words().join(" ");
    let phrase = hermione_sync::keys::RecoveryPhrase::parse(&words).unwrap();
    let mut spare = engine::recover(&net, relay, &phrase, "Spare laptop").unwrap();
    let mut spare_file = fixture();
    let synced = spare.sync(&net, &spare_file).unwrap();
    apply(&mut spare_file, synced, &mut spare);
    assert_eq!(summary(&spare_file), json!("From the iPad, again"));
    let synced = spare.sync(&net, &spare_file).unwrap();
    apply(&mut spare_file, synced, &mut spare);
    let synced = mac.sync(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let names: Vec<String> = mac
        .devices(&net)
        .unwrap()
        .into_iter()
        .map(|d| d.name)
        .collect();
    assert_eq!(names.len(), 3, "{names:?}");
    assert!(names.contains(&"Spare laptop".to_string()));

    // The iPad is lost: the Mac removes it. The spare picks up the new key; the iPad is out.
    let ipad_id = engine::hex(&ipad.device_id());
    let synced = mac.remove_device(&net, &ipad_id, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let listed = mac.devices(&net).unwrap();
    assert!(listed.iter().find(|d| d.id == ipad_id).unwrap().removed);
    assert!(listed.iter().any(|d| d.this_device && d.name == "Test Mac"));
    mac_file = edit(&mac_file, "After the iPad was lost");
    let synced = mac.sync(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let synced = spare.sync(&net, &spare_file).unwrap();
    apply(&mut spare_file, synced, &mut spare);
    assert_eq!(summary(&spare_file), json!("After the iPad was lost"));
    assert!(matches!(
        ipad.sync(&net, &ipad_file),
        Err(EngineError::Removed)
    ));
}

#[test]
fn many_changes_leave_a_snapshot_and_a_new_device_starts_from_it() {
    let net = Local {
        relay: Relay::open(None, Config::default()).unwrap(),
        runtime: tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap(),
    };
    let mut mac_file = fixture();
    let (mut mac, phrase) =
        Engine::create(&net, "https://relay.test", "Mac", &mac_file, None).unwrap();
    let mut ipad = engine::recover(&net, "https://relay.test", &phrase, "iPad").unwrap();
    ipad.compact_after = 20;
    let mut ipad_file = fixture();
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    for n in 0..25 {
        mac_file = edit(&mac_file, &format!("Edit {n}"));
        let synced = mac.sync(&net, &mac_file).unwrap();
        apply(&mut mac_file, synced, &mut mac);
    }
    // The iPad reads them all and leaves a snapshot; a later device starts from it.
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    assert_eq!(summary(&ipad_file), summary(&mac_file));
    let mut late = engine::recover(&net, "https://relay.test", &phrase, "Late").unwrap();
    let mut late_file = fixture();
    let synced = late.sync(&net, &late_file).unwrap();
    // A snapshot per document, not 25 envelopes for the project.
    assert!(synced.received < 25, "{} arrived", synced.received);
    apply(&mut late_file, synced, &mut late);
    assert_eq!(late_file["workspaces"], mac_file["workspaces"]);
}

/// Run one Wi-Fi exchange between two engines over a real local connection:
/// `server` listens, `client` connects. Returns what each merged.
fn wifi(
    client: &mut Engine,
    client_file: &mut Value,
    server: &mut Engine,
    server_file: &mut Value,
) -> (usize, usize) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let serving = server.nearby_offer(server_file).unwrap();
    let answering = std::thread::spawn(move || {
        let (stream, _) = listener.accept().unwrap();
        serving.answer(stream).unwrap()
    });
    let offer = client.nearby_offer(client_file).unwrap();
    let got = offer.connect(address).unwrap();
    let answered = answering.join().unwrap();
    assert_eq!(got.peer, server.device_id());
    assert_eq!(answered.peer, client.device_id());
    let synced = client.nearby_take(client_file, &got.received).unwrap();
    let client_merged = synced.received;
    apply(client_file, synced, client);
    let synced = server.nearby_take(server_file, &answered.received).unwrap();
    let server_merged = synced.received;
    apply(server_file, synced, server);
    (client_merged, server_merged)
}

#[test]
fn wifi_sync_with_no_relay_then_the_relay_catches_up() {
    let net = Local {
        relay: Relay::open(None, Config::default()).unwrap(),
        runtime: tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap(),
    };
    let relay = "https://relay.test";

    // Paired through the relay, as always.
    let mut mac_file = fixture();
    let (mut mac, _) = Engine::create(&net, relay, "Test Mac", &mac_file, None).unwrap();
    let synced = mac.sync(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let (link, _, _) = mac.invite(&net).unwrap();
    let joining = Joining::start(&net, &link, "Test iPad").unwrap();
    mac.invite_answer(&net).unwrap().unwrap();
    let synced = mac.invite_confirm(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let Ok(mut ipad) = joining.finish(&net).unwrap() else {
        panic!("welcomed")
    };
    let mut ipad_file = fixture();
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    assert_eq!(ipad_file["workspaces"], mac_file["workspaces"]);

    // The internet goes. The Mac's edit reaches the iPad over Wi-Fi.
    mac_file = edit(&mac_file, "Over Wi-Fi from the Mac");
    assert!(matches!(
        mac.sync(&Offline, &mac_file),
        Err(EngineError::Offline(_))
    ));
    let (to_ipad, to_mac) = wifi(&mut ipad, &mut ipad_file, &mut mac, &mut mac_file);
    assert_eq!((to_ipad, to_mac), (1, 0));
    assert_eq!(summary(&ipad_file), json!("Over Wi-Fi from the Mac"));

    // And back the other way, with the Mac connecting this time.
    ipad_file = edit(&ipad_file, "Over Wi-Fi from the iPad");
    let (to_mac, to_ipad) = wifi(&mut mac, &mut mac_file, &mut ipad, &mut ipad_file);
    assert_eq!((to_mac, to_ipad), (1, 0));
    assert_eq!(summary(&mac_file), json!("Over Wi-Fi from the iPad"));
    assert_eq!(ipad_file["workspaces"], mac_file["workspaces"]);

    // Nothing new: nothing moves.
    assert_eq!(
        wifi(&mut mac, &mut mac_file, &mut ipad, &mut ipad_file),
        (0, 0)
    );

    // The Mac restarts before the internet is back: what it sealed for the
    // iPad still waits for the relay.
    let (documents, log) = mac.documents();
    let secrets = Secrets::from_bytes(&mac.secrets().to_bytes()).unwrap();
    let mut mac = Engine::load(&mac.state(), &documents, &log, secrets).unwrap();

    // The internet's back. Each sends its own; the other's is already merged.
    let synced = mac.sync(&net, &mac_file).unwrap();
    assert_eq!(synced.sent, 1, "the Wi-Fi edit, uploaded late");
    apply(&mut mac_file, synced, &mut mac);
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    assert_eq!(synced.sent, 1);
    assert!(
        synced.store.is_none(),
        "the Mac's edit came by Wi-Fi already"
    );
    apply(&mut ipad_file, synced, &mut ipad);
    let synced = mac.sync(&net, &mac_file).unwrap();
    assert!(synced.store.is_none());

    // A device that only ever used the relay sees both edits.
    let (link, _, _) = mac.invite(&net).unwrap();
    let joining = Joining::start(&net, &link, "Test Phone").unwrap();
    mac.invite_answer(&net).unwrap().unwrap();
    let synced = mac.invite_confirm(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let Ok(mut phone) = joining.finish(&net).unwrap() else {
        panic!("welcomed")
    };
    let mut phone_file = fixture();
    let synced = phone.sync(&net, &phone_file).unwrap();
    apply(&mut phone_file, synced, &mut phone);
    assert_eq!(summary(&phone_file), json!("Over Wi-Fi from the iPad"));
    assert_eq!(phone_file["workspaces"], mac_file["workspaces"]);
}

#[test]
fn snapshots_trim_the_wifi_log_and_wifi_keeps_working() {
    let net = Local {
        relay: Relay::open(None, Config::default()).unwrap(),
        runtime: tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap(),
    };
    let mut mac_file = fixture();
    let (mut mac, _) =
        Engine::create(&net, "https://relay.test", "Test Mac", &mac_file, None).unwrap();
    let synced = mac.sync(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let (link, _, _) = mac.invite(&net).unwrap();
    let joining = Joining::start(&net, &link, "Test iPad").unwrap();
    mac.invite_answer(&net).unwrap().unwrap();
    let synced = mac.invite_confirm(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let Ok(mut ipad) = joining.finish(&net).unwrap() else {
        panic!("welcomed")
    };
    let mut ipad_file = fixture();
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    mac.compact_after = 5;
    ipad.compact_after = 5;

    // Many edits through the relay: the log grows, then snapshots let it go.
    let mut most = (0, 0);
    for round in 0..12 {
        mac_file = edit(&mac_file, &format!("Mac edit {round}"));
        let synced = mac.sync(&net, &mac_file).unwrap();
        apply(&mut mac_file, synced, &mut mac);
        let synced = ipad.sync(&net, &ipad_file).unwrap();
        apply(&mut ipad_file, synced, &mut ipad);
        most = (most.0.max(mac.log_len()), most.1.max(ipad.log_len()));
    }
    assert_eq!(summary(&ipad_file), json!("Mac edit 11"));
    assert!(
        mac.log_len() < most.0,
        "the Mac let go: {} of {}",
        mac.log_len(),
        most.0
    );
    assert!(
        ipad.log_len() < most.1,
        "the iPad let go: {} of {}",
        ipad.log_len(),
        most.1
    );

    // Over Wi-Fi nothing comes back that was let go.
    let (mac_len, ipad_len) = (mac.log_len(), ipad.log_len());
    assert_eq!(
        wifi(&mut ipad, &mut ipad_file, &mut mac, &mut mac_file),
        (0, 0)
    );
    assert_eq!((mac.log_len(), ipad.log_len()), (mac_len, ipad_len));

    // After a restart too.
    let (documents, log) = mac.documents();
    let secrets = Secrets::from_bytes(&mac.secrets().to_bytes()).unwrap();
    let mut mac = Engine::load(&mac.state(), &documents, &log, secrets).unwrap();
    assert_eq!(
        wifi(&mut ipad, &mut ipad_file, &mut mac, &mut mac_file),
        (0, 0)
    );
    assert_eq!(mac.log_len(), mac_len);

    // And a new edit still travels, offline.
    mac_file = edit(&mac_file, "After the snapshot, over Wi-Fi");
    assert_eq!(
        wifi(&mut ipad, &mut ipad_file, &mut mac, &mut mac_file),
        (1, 0)
    );
    assert_eq!(summary(&ipad_file), json!("After the snapshot, over Wi-Fi"));
}

/// Attachment files kept on a device, by attachment id.
#[derive(Default)]
struct Files(std::collections::HashMap<String, Vec<u8>>);

impl engine::Files for Files {
    fn read(&self, id: &str) -> Option<Vec<u8>> {
        self.0.get(id).cloned()
    }
}

fn attach(store: &Value, id: &str, name: &str, size: usize) -> Value {
    let mut next = store.clone();
    let issue = &mut next["workspaces"]["hermione"]["issues"][ISSUE];
    if !issue["attachments"].is_array() {
        issue["attachments"] = json!([]);
    }
    issue["attachments"].as_array_mut().unwrap().push(json!({
        "id": id,
        "name": name,
        "size": size,
        "contentType": "application/octet-stream",
        "addedAt": "2026-11-26T12:00:00.000Z",
        "authorId": "someone",
    }));
    next
}

fn blob_of(store: &Value, id: &str) -> Option<String> {
    store["workspaces"]["hermione"]["issues"][ISSUE]["attachments"]
        .as_array()?
        .iter()
        .find(|record| record["id"] == id)?["blob"]
        .as_str()
        .map(str::to_string)
}

#[test]
fn attachments_upload_fetch_on_demand_and_unused_ones_are_swept() {
    let net = Local {
        relay: Relay::open(None, Config::default()).unwrap(),
        runtime: tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap(),
    };
    let mut mac_file = fixture();
    let (mut mac, _) =
        Engine::create(&net, "https://relay.test", "Test Mac", &mac_file, None).unwrap();
    let synced = mac.sync(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);

    // Two files added on the Mac: a small one and one of two parts.
    let small: Vec<u8> = b"a small note".to_vec();
    let large: Vec<u8> = (0..(5 << 20)).map(|i| (i % 251) as u8).collect();
    let mut files = Files::default();
    files.0.insert("att-small".into(), small.clone());
    files.0.insert("att-large".into(), large.clone());
    mac_file = attach(&mac_file, "att-small", "note.txt", small.len());
    mac_file = attach(&mac_file, "att-large", "video.bin", large.len());
    let synced = mac.sync_files(&net, &mac_file, &files).unwrap();
    assert_eq!(synced.uploaded, 2);
    assert!(synced.attachment_error.is_none());
    apply(&mut mac_file, synced, &mut mac);
    let small_blob = blob_of(&mac_file, "att-small").expect("named");
    let large_blob = blob_of(&mac_file, "att-large").expect("named");
    assert_ne!(small_blob, large_blob);

    // Nothing to upload the next time.
    let synced = mac.sync_files(&net, &mac_file, &files).unwrap();
    assert_eq!(synced.uploaded, 0);
    assert!(synced.store.is_none());

    // The iPad learns the names and fetches a file when it's opened.
    let (link, _, _) = mac.invite(&net).unwrap();
    let joining = Joining::start(&net, &link, "Test iPad").unwrap();
    mac.invite_answer(&net).unwrap().unwrap();
    let synced = mac.invite_confirm(&net, &mac_file).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    let Ok(mut ipad) = joining.finish(&net).unwrap() else {
        panic!("welcomed")
    };
    let mut ipad_file = fixture();
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    assert_eq!(blob_of(&ipad_file, "att-large"), Some(large_blob.clone()));
    assert_eq!(ipad.fetch_attachment(&net, &small_blob).unwrap(), small);
    assert_eq!(ipad.fetch_attachment(&net, &large_blob).unwrap(), large);
    assert!(ipad.fetch_attachment(&net, &"0".repeat(64)).is_err());

    // The large one is removed on the iPad.
    let issue = &mut ipad_file["workspaces"]["hermione"]["issues"][ISSUE];
    issue["attachments"]
        .as_array_mut()
        .unwrap()
        .retain(|record| record["id"] != "att-large");
    let synced = ipad.sync(&net, &ipad_file).unwrap();
    apply(&mut ipad_file, synced, &mut ipad);
    let synced = mac.sync_files(&net, &mac_file, &files).unwrap();
    apply(&mut mac_file, synced, &mut mac);
    assert_eq!(blob_of(&mac_file, "att-large"), None);
    assert_eq!(synced_uploads_again(&net, &mut mac, &mac_file, &files), 0);

    // Within the grace period nothing goes.
    assert_eq!(mac.sweep_attachments(&net, &mac_file).unwrap(), 0);
    // Past it, only the unused one does, and it can't be fetched any more.
    mac.attachment_grace = 0;
    assert_eq!(mac.sweep_attachments(&net, &mac_file).unwrap(), 1);
    assert_eq!(mac.sweep_attachments(&net, &mac_file).unwrap(), 0);
    assert!(ipad.fetch_attachment(&net, &large_blob).is_err());
    assert_eq!(ipad.fetch_attachment(&net, &small_blob).unwrap(), small);
    // Strangers can't list or delete them.
    let path = format!("/v1/vaults/{}/blobs", engine::hex(&mac.vault));
    assert_eq!(
        net.call("GET", &path, None, Vec::new()).unwrap().status,
        401
    );
    let one = format!("{path}/{small_blob}");
    assert_eq!(
        net.call("DELETE", &one, None, Vec::new()).unwrap().status,
        401
    );
    assert_eq!(ipad.fetch_attachment(&net, &small_blob).unwrap(), small);
}

/// Sync again and say how many attachments went up: none, once each has a name.
fn synced_uploads_again(net: &Local, engine: &mut Engine, file: &Value, files: &Files) -> usize {
    engine.sync_files(net, file, files).unwrap().uploaded
}
