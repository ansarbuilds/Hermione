//! Devices that edit apart and then merge, in every order, end with the same file.

use std::path::Path;

use hermione_sync::Replica;
use serde_json::{json, Value};

const FIXTURE: &str = "../../packages/core/fixtures/upgrade/v3/workspace.json";

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(FIXTURE);
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

/// A device that joined from the first device's documents.
fn join(device: &[u8], from: &mut Replica) -> Replica {
    Replica::load(device, &from.save()).unwrap()
}

fn issue<'a>(store: &'a mut Value, id: &str) -> &'a mut Value {
    &mut store["workspaces"]["hermione"]["issues"][id]
}

const ISSUE: &str = "018f8000-0000-4000-8000-000000000001";

/// Lists the documents keep in time order come back in that order, and sets
/// (labels, watchers) without repeats; older files can hold a watcher twice.
fn sorted_lists(mut store: Value) -> Value {
    for workspace in store["workspaces"].as_object_mut().unwrap().values_mut() {
        for issue in workspace["issues"].as_object_mut().unwrap().values_mut() {
            for (field, by) in [
                ("comments", "createdAt"),
                ("worklogs", "loggedAt"),
                ("attachments", "addedAt"),
                ("activity", "at"),
            ] {
                if let Some(list) = issue.get_mut(field).and_then(Value::as_array_mut) {
                    list.sort_by(|a, b| {
                        (a[by].as_str(), a["id"].as_str()).cmp(&(b[by].as_str(), b["id"].as_str()))
                    });
                }
            }
            for field in ["labels", "watcherIds"] {
                if let Some(list) = issue.get_mut(field).and_then(Value::as_array_mut) {
                    let mut seen = std::collections::HashSet::new();
                    list.retain(|item| seen.insert(item.to_string()));
                }
            }
            if let Some(list) = issue.get_mut("links").and_then(Value::as_array_mut) {
                list.sort_by_key(|link| {
                    format!(
                        "{}:{}",
                        link["type"].as_str().unwrap_or(""),
                        link["issueId"].as_str().unwrap_or("")
                    )
                });
            }
        }
    }
    store
}

#[test]
fn the_documents_give_back_the_file() {
    let store = fixture();
    let replica = Replica::import(b"device-a", &store).unwrap();
    let back = replica.projection(&store);
    assert_eq!(sorted_lists(back), sorted_lists(store));
}

#[test]
fn an_unchanged_file_writes_nothing() {
    let store = fixture();
    let mut replica = Replica::import(b"device-a", &store).unwrap();
    assert!(!replica.commit(&store).unwrap());
    let mut edited = store.clone();
    issue(&mut edited, ISSUE)["priority"] = json!("low");
    assert!(replica.commit(&edited).unwrap());
}

#[test]
fn edits_on_three_devices_all_survive_in_any_order() {
    let store = fixture();
    let mut a = Replica::import(b"device-a", &store).unwrap();
    let mut b = join(b"device-b", &mut a);
    let mut c = join(b"device-c", &mut a);

    // A renames the issue and starts the description; B changes its priority,
    // comments and adds a label; C ends the description and adds another label.
    let description = issue(&mut store.clone(), ISSUE)["description"]
        .as_str()
        .unwrap()
        .to_string();
    let mut on_a = store.clone();
    issue(&mut on_a, ISSUE)["summary"] = json!("Renamed on A");
    issue(&mut on_a, ISSUE)["description"] = json!(format!("Alpha. {description}"));
    a.commit(&on_a).unwrap();

    let mut on_b = store.clone();
    issue(&mut on_b, ISSUE)["priority"] = json!("highest");
    issue(&mut on_b, ISSUE)["comments"] = json!([{"id": "c-b", "authorId": "u", "body": "From B", "createdAt": "2026-11-26T10:00:00.000Z"}]);
    issue(&mut on_b, ISSUE)["labels"] = json!(["foundation", "from-b"]);
    b.commit(&on_b).unwrap();

    let mut on_c = store.clone();
    issue(&mut on_c, ISSUE)["description"] = json!(format!("{description} Omega."));
    issue(&mut on_c, ISSUE)["comments"] = json!([{"id": "c-c", "authorId": "u", "body": "From C", "createdAt": "2026-11-26T09:00:00.000Z"}]);
    issue(&mut on_c, ISSUE)["labels"] = json!(["foundation", "from-c"]);
    c.commit(&on_c).unwrap();

    let (mut a2, mut b2, mut c2) = (join(b"a", &mut a), join(b"b", &mut b), join(b"c", &mut c));
    a.merge(&mut b).unwrap();
    a.merge(&mut c).unwrap();
    b2.merge(&mut c).unwrap();
    b2.merge(&mut a2).unwrap();
    c2.merge(&mut a2).unwrap();
    c2.merge(&mut b).unwrap();

    let merged = a.projection(&store);
    assert_eq!(merged, b2.projection(&store));
    assert_eq!(merged, c2.projection(&store));

    let issue = &merged["workspaces"]["hermione"]["issues"][ISSUE];
    assert_eq!(issue["summary"], "Renamed on A");
    assert_eq!(issue["priority"], "highest");
    assert_eq!(
        issue["description"],
        json!(format!("Alpha. {description} Omega."))
    );
    let comments: Vec<&str> = issue["comments"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["id"].as_str().unwrap())
        .collect();
    assert_eq!(comments, ["c-c", "c-b"], "both comments, oldest first");
    let labels = issue["labels"].as_array().unwrap();
    assert_eq!(labels.len(), 3);
    assert!(labels.contains(&json!("from-b")) && labels.contains(&json!("from-c")));
}

#[test]
fn the_same_field_settles_on_one_value_everywhere() {
    let store = fixture();
    let mut a = Replica::import(b"device-a", &store).unwrap();
    let mut b = join(b"device-b", &mut a);
    for (replica, value) in [(&mut a, "low"), (&mut b, "lowest")] {
        let mut edited = store.clone();
        issue(&mut edited, ISSUE)["priority"] = json!(value);
        replica.commit(&edited).unwrap();
    }
    let mut a_copy = join(b"a", &mut a);
    a.merge(&mut b).unwrap();
    b.merge(&mut a_copy).unwrap();
    assert_eq!(a.projection(&store), b.projection(&store));
}

#[test]
fn a_deleted_issue_and_an_edit_elsewhere_both_land() {
    let store = fixture();
    let mut a = Replica::import(b"device-a", &store).unwrap();
    let mut b = join(b"device-b", &mut a);
    let other = "018f8000-0000-4000-8000-000000000002";

    let mut on_a = store.clone();
    on_a["workspaces"]["hermione"]["issues"]
        .as_object_mut()
        .unwrap()
        .remove(other);
    a.commit(&on_a).unwrap();
    let mut on_b = store.clone();
    issue(&mut on_b, ISSUE)["storyPoints"] = json!(3);
    b.commit(&on_b).unwrap();

    a.merge(&mut b).unwrap();
    let merged = a.projection(&store);
    let issues = &merged["workspaces"]["hermione"]["issues"];
    assert!(issues.get(other).is_none());
    assert_eq!(issues[ISSUE]["storyPoints"], 3);
}

#[test]
fn page_bodies_merge_by_character_and_local_fields_stay_put() {
    let store = fixture();
    let page = store["workspaces"]["hermione"]["pages"]
        .as_object()
        .unwrap()
        .keys()
        .next()
        .unwrap()
        .clone();
    let body = store["workspaces"]["hermione"]["pages"][&page]["body"]
        .as_str()
        .unwrap()
        .to_string();
    let mut a = Replica::import(b"device-a", &store).unwrap();
    let mut b = join(b"device-b", &mut a);

    let mut on_a = store.clone();
    on_a["workspaces"]["hermione"]["pages"][&page]["body"] = json!(format!("Top line.\n{body}"));
    a.commit(&on_a).unwrap();
    let mut on_b = store.clone();
    on_b["workspaces"]["hermione"]["pages"][&page]["body"] = json!(format!("{body}\nBottom line."));
    on_b["revision"] = json!(999);
    b.commit(&on_b).unwrap();

    a.merge(&mut b).unwrap();
    let merged = a.projection(&store);
    assert_eq!(
        merged["workspaces"]["hermione"]["pages"][&page]["body"],
        json!(format!("Top line.\n{body}\nBottom line."))
    );
    assert_eq!(
        merged["revision"], store["revision"],
        "the revision is this device's own"
    );
}

#[test]
fn saved_documents_load_back() {
    let store = fixture();
    let mut a = Replica::import(b"device-a", &store).unwrap();
    let again = Replica::load(b"device-a", &a.save()).unwrap();
    assert_eq!(again.projection(&store), a.projection(&store));
}
