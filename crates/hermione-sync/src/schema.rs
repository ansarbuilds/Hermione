//! How the v3 file's lists and strings map onto Automerge (decision 004, section 1).
//!
//! Most of the file is maps keyed by id already. The exceptions are listed
//! here by path, with `*` standing for any id:
//! - long text that should merge by character (issue descriptions, page bodies);
//! - lists of items with ids, stored as maps so two devices adding a comment
//!   both keep theirs, and read back in time order;
//! - sets (labels, watchers), stored as name → first position;
//! - every other list is replaced whole when it changes.

use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Doc {
    Vault,
    Project,
    Page,
}

#[derive(Clone, Copy)]
pub enum Shape {
    /// Items keyed by `key`, read back sorted by the `order` field, then key.
    Keyed {
        key: fn(&Value) -> Option<String>,
        order: &'static str,
    },
    Set,
    Whole,
}

fn by_id(item: &Value) -> Option<String> {
    item.get("id").and_then(Value::as_str).map(str::to_string)
}

fn by_link(item: &Value) -> Option<String> {
    Some(format!(
        "{}:{}",
        item.get("type")?.as_str()?,
        item.get("issueId")?.as_str()?
    ))
}

/// A page version has no id; when and by whom identifies it.
fn by_version(item: &Value) -> Option<String> {
    Some(format!(
        "{}|{}",
        item.get("savedAt")?.as_str()?,
        item.get("authorId")?.as_str()?
    ))
}

fn matches(path: &[String], pattern: &[&str]) -> bool {
    path.len() == pattern.len()
        && path
            .iter()
            .zip(pattern)
            .all(|(segment, want)| *want == "*" || segment == want)
}

pub fn is_text(doc: Doc, path: &[String]) -> bool {
    match doc {
        Doc::Project => matches(path, &["issues", "*", "description"]),
        Doc::Page => matches(path, &["body"]),
        Doc::Vault => false,
    }
}

/// How a list at `path` is stored.
pub fn list(doc: Doc, path: &[String]) -> Shape {
    let keyed = |key, order| Shape::Keyed { key, order };
    match doc {
        Doc::Project => {
            if path.len() == 3 && path[0] == "issues" {
                return match path[2].as_str() {
                    "comments" => keyed(by_id, "createdAt"),
                    "worklogs" => keyed(by_id, "loggedAt"),
                    "attachments" => keyed(by_id, "addedAt"),
                    "activity" => keyed(by_id, "at"),
                    "links" => keyed(by_link, ""),
                    "labels" | "watcherIds" => Shape::Set,
                    _ => Shape::Whole,
                };
            }
            if matches(path, &["pages", "*", "comments"]) {
                return keyed(by_id, "createdAt");
            }
            Shape::Whole
        }
        Doc::Page if matches(path, &["versions"]) => keyed(by_version, "savedAt"),
        Doc::Vault if matches(path, &["removed"]) => Shape::Set,
        _ => Shape::Whole,
    }
}
