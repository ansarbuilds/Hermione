//! Hermione's data as Automerge documents (docs/decisions/004-sync.md).
//!
//! A [`Replica`] is one device's copy: a vault document (the project list,
//! profile), one document per project (the v3 workspace record, without page
//! bodies) and one per page (its body as text, and its earlier versions).
//!
//! The app keeps reading and writing the same v3 `workspace.json` it always
//! has. [`Replica::commit`] takes that file as the app just saved it and
//! writes only what changed into the documents; [`Replica::projection`] turns
//! the documents (merged with other devices) back into that file. Merging is
//! Automerge's: changes to different fields all survive, and two writes to the
//! same field settle on the same value everywhere.
//!
//! Between devices, changes travel as sealed, signed [`envelope`]s;
//! [`exchange`] turns a replica's new changes into envelopes and back.

pub mod blobs;
pub mod devices;
pub mod engine;
pub mod envelope;
pub mod exchange;
pub mod keys;
pub mod nearby;
pub mod pairing;
mod random;
mod reconcile;
mod schema;

use std::collections::BTreeMap;

use automerge::{ActorId, AutoCommit, Change, ChangeHash, ROOT};
use serde_json::{json, Map, Value};

pub use reconcile::to_json;

#[derive(Debug)]
pub enum Error {
    Automerge(automerge::AutomergeError),
    /// The input wasn't a v3 store, or a document didn't have the expected shape.
    Shape(String),
    /// An envelope didn't check out, or held a change it shouldn't.
    Envelope(envelope::EnvelopeError),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Automerge(error) => write!(f, "{error}"),
            Error::Shape(message) => f.write_str(message),
            Error::Envelope(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<automerge::AutomergeError> for Error {
    fn from(error: automerge::AutomergeError) -> Self {
        Error::Automerge(error)
    }
}

impl From<envelope::EnvelopeError> for Error {
    fn from(error: envelope::EnvelopeError) -> Self {
        Error::Envelope(error)
    }
}

pub type Result<T> = std::result::Result<T, Error>;

/// Fields of the v3 file that stay on this device (decision 004, "Not synced").
const LOCAL_FIELDS: [&str; 4] = ["revision", "lastOpened", "assistant", "license"];

pub struct Replica {
    actor: ActorId,
    vault: AutoCommit,
    /// By workspace id.
    projects: BTreeMap<String, AutoCommit>,
    /// By page id.
    pages: BTreeMap<String, AutoCommit>,
    /// Pages two devices wrote at the same time, found while receiving (E9).
    conflicts: Vec<PageConflict>,
}

/// A page body two devices changed at the same time. Automerge kept both
/// sets of edits in `merged`, but mixed writing can read badly, so each
/// side's text is kept too, for the side-by-side view.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PageConflict {
    pub page: String,
    /// The device whose changes arrived.
    pub from: Vec<u8>,
    /// This device's text just before.
    pub mine: String,
    /// The other device's text, without this device's edits.
    pub theirs: String,
    pub merged: String,
}

impl PageConflict {
    /// Both devices find the same conflict; only one of them keeps it (the
    /// lower device id), so the page's history doesn't get two pairs.
    pub fn is_mine_to_keep(&self, me: &[u8]) -> bool {
        me < self.from.as_slice()
    }
}

fn body_of(doc: &AutoCommit) -> String {
    reconcile::to_json(doc, &ROOT, schema::Doc::Page, &mut Vec::new())["body"]
        .as_str()
        .unwrap_or("")
        .to_string()
}

impl Replica {
    fn doc(&self) -> AutoCommit {
        AutoCommit::new().with_actor(self.actor.clone())
    }

    /// An empty copy for a device. `device` must differ between devices (a random id).
    pub fn new(device: &[u8]) -> Replica {
        let actor = ActorId::from(device);
        Replica {
            vault: AutoCommit::new().with_actor(actor.clone()),
            actor,
            projects: BTreeMap::new(),
            pages: BTreeMap::new(),
            conflicts: Vec::new(),
        }
    }

    /// The page conflicts found since the last call.
    pub fn take_conflicts(&mut self) -> Vec<PageConflict> {
        std::mem::take(&mut self.conflicts)
    }

    /// The one-time import (E13): build every document from a v3 store. Only
    /// the first device does this; others start from its documents.
    pub fn import(device: &[u8], store: &Value) -> Result<Replica> {
        let mut replica = Replica::new(device);
        replica.commit(store)?;
        Ok(replica)
    }

    /// Write `store` (the v3 file as just saved) into the documents, touching
    /// only what differs from them. Returns true when anything changed.
    pub fn commit(&mut self, store: &Value) -> Result<bool> {
        let store = store
            .as_object()
            .ok_or_else(|| Error::Shape("A store is an object.".into()))?;
        if store.get("version").and_then(Value::as_u64) != Some(3) {
            return Err(Error::Shape("Only v3 stores can be synced.".into()));
        }
        let workspaces = store
            .get("workspaces")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        let empty = Map::new();
        let page_versions = store
            .get("pageVersions")
            .and_then(Value::as_object)
            .unwrap_or(&empty);
        let mut changed = false;

        // The vault: which project lives at which address, order, removed, profile.
        let mut projects = Map::new();
        for (slug, record) in &workspaces {
            let id = record
                .get("id")
                .and_then(Value::as_str)
                .ok_or_else(|| Error::Shape(format!("Workspace {slug} has no id.")))?;
            projects.insert(slug.clone(), Value::String(id.to_string()));
        }
        let mut vault = Map::new();
        vault.insert("projects".into(), Value::Object(projects));
        vault.insert(
            "order".into(),
            store.get("order").cloned().unwrap_or(json!([])),
        );
        vault.insert(
            "removed".into(),
            store.get("removed").cloned().unwrap_or(json!([])),
        );
        if let Some(profile) = store.get("profile").filter(|value| !value.is_null()) {
            vault.insert("profile".into(), profile.clone());
        }
        // The device list and the recovery lock aren't in workspace.json; keep them.
        let current = reconcile::to_json(&self.vault, &ROOT, schema::Doc::Vault, &mut Vec::new());
        for kept in ["devices", "recovery"] {
            if let Some(value) = current.get(kept) {
                vault.insert(kept.into(), value.clone());
            }
        }
        changed |= reconcile::root(&mut self.vault, &vault, schema::Doc::Vault)?;

        for (slug, record) in &workspaces {
            let mut record = record
                .as_object()
                .cloned()
                .ok_or_else(|| Error::Shape(format!("Workspace {slug} isn't an object.")))?;
            let id = record["id"].as_str().unwrap_or_default().to_string();
            // Page bodies and versions go in their own documents.
            let versions = page_versions.get(slug).and_then(Value::as_object);
            if let Some(Value::Object(pages)) = record.get_mut("pages") {
                for (page_id, page) in pages.iter_mut() {
                    let Some(page) = page.as_object_mut() else {
                        continue;
                    };
                    let body = page.remove("body").unwrap_or(Value::String(String::new()));
                    let mut doc = Map::new();
                    doc.insert("body".into(), body);
                    doc.insert(
                        "versions".into(),
                        versions
                            .and_then(|v| v.get(page_id))
                            .cloned()
                            .unwrap_or(json!([])),
                    );
                    let fresh = self.doc();
                    let page_doc = self.pages.entry(page_id.clone()).or_insert(fresh);
                    changed |= reconcile::root(page_doc, &doc, schema::Doc::Page)?;
                }
            }
            let fresh = self.doc();
            let project = self.projects.entry(id).or_insert(fresh);
            changed |= reconcile::root(project, &record, schema::Doc::Project)?;
        }
        Ok(changed)
    }

    /// The v3 store the documents describe now. Fields that stay on this
    /// device (revision, lastOpened, assistant, licence) come from `local`,
    /// usually the file as it was last read.
    pub fn projection(&self, local: &Value) -> Value {
        let vault = reconcile::to_json(&self.vault, &ROOT, schema::Doc::Vault, &mut Vec::new());
        let mut out = Map::new();
        out.insert("version".into(), json!(3));
        for field in LOCAL_FIELDS {
            if let Some(value) = local.get(field) {
                out.insert(field.into(), value.clone());
            }
        }
        out.entry("revision").or_insert(json!(0));
        out.entry("lastOpened").or_insert(Value::Null);

        let mut workspaces = Map::new();
        let mut page_versions = Map::new();
        if let Some(Value::Object(projects)) = vault.get("projects") {
            for (slug, id) in projects {
                let Some(doc) = id.as_str().and_then(|id| self.projects.get(id)) else {
                    continue;
                };
                let mut record =
                    reconcile::to_json(doc, &ROOT, schema::Doc::Project, &mut Vec::new());
                let mut versions = Map::new();
                if let Some(Value::Object(pages)) = record.get_mut("pages") {
                    for (page_id, page) in pages.iter_mut() {
                        let Some(page_doc) = self.pages.get(page_id) else {
                            continue;
                        };
                        let content =
                            reconcile::to_json(page_doc, &ROOT, schema::Doc::Page, &mut Vec::new());
                        if let Some(page) = page.as_object_mut() {
                            page.insert(
                                "body".into(),
                                content
                                    .get("body")
                                    .cloned()
                                    .unwrap_or(Value::String(String::new())),
                            );
                        }
                        if let Some(list) = content
                            .get("versions")
                            .filter(|list| list.as_array().is_some_and(|list| !list.is_empty()))
                        {
                            versions.insert(page_id.clone(), list.clone());
                        }
                    }
                }
                if !versions.is_empty() {
                    page_versions.insert(slug.clone(), Value::Object(versions));
                }
                workspaces.insert(slug.clone(), record);
            }
        }
        out.insert("workspaces".into(), Value::Object(workspaces));
        out.insert("pageVersions".into(), Value::Object(page_versions));
        // Two devices can add the same address to the order at once; keep the first.
        let mut seen = std::collections::HashSet::new();
        let order: Vec<Value> = vault
            .get("order")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|slug| seen.insert(slug.to_string()))
            .cloned()
            .collect();
        out.insert("order".into(), Value::Array(order));
        out.insert(
            "removed".into(),
            vault.get("removed").cloned().unwrap_or(json!([])),
        );
        if let Some(profile) = vault.get("profile") {
            out.insert("profile".into(), profile.clone());
        }
        Value::Object(out)
    }

    /// Bring in everything `other` has that this copy doesn't.
    pub fn merge(&mut self, other: &mut Replica) -> Result<()> {
        self.vault.merge(&mut other.vault)?;
        for (id, doc) in other.projects.iter_mut() {
            match self.projects.get_mut(id) {
                Some(mine) => {
                    mine.merge(doc)?;
                }
                None => {
                    self.projects
                        .insert(id.clone(), doc.fork().with_actor(self.actor.clone()));
                }
            }
        }
        for (id, doc) in other.pages.iter_mut() {
            match self.pages.get_mut(id) {
                Some(mine) => {
                    mine.merge(doc)?;
                }
                None => {
                    self.pages
                        .insert(id.clone(), doc.fork().with_actor(self.actor.clone()));
                }
            }
        }
        Ok(())
    }

    /// Every document as bytes, by name ("vault", "project/<id>", "page/<id>").
    pub fn save(&mut self) -> BTreeMap<String, Vec<u8>> {
        let mut out = BTreeMap::new();
        out.insert("vault".to_string(), self.vault.save());
        for (id, doc) in self.projects.iter_mut() {
            out.insert(format!("project/{id}"), doc.save());
        }
        for (id, doc) in self.pages.iter_mut() {
            out.insert(format!("page/{id}"), doc.save());
        }
        out
    }

    /// A device's copy from saved documents (its own, or another device's when joining).
    pub fn load(device: &[u8], saved: &BTreeMap<String, Vec<u8>>) -> Result<Replica> {
        let mut replica = Replica::new(device);
        for (name, bytes) in saved {
            let doc = AutoCommit::load(bytes)?.with_actor(replica.actor.clone());
            if name == "vault" {
                replica.vault = doc;
            } else if let Some(id) = name.strip_prefix("project/") {
                replica.projects.insert(id.to_string(), doc);
            } else if let Some(id) = name.strip_prefix("page/") {
                replica.pages.insert(id.to_string(), doc);
            } else {
                return Err(Error::Shape(format!("Unknown document {name}.")));
            }
        }
        Ok(replica)
    }

    /// One document as bytes (a snapshot of it, E11).
    pub fn save_doc(&mut self, name: &str) -> Result<Vec<u8>> {
        Ok(self.named(name)?.save())
    }

    /// Merge a whole saved document (a snapshot) into this copy's.
    pub fn merge_doc(&mut self, name: &str, bytes: &[u8]) -> Result<()> {
        let mut other = AutoCommit::load(bytes)?;
        self.named(name)?.merge(&mut other)?;
        Ok(())
    }

    /// The documents this copy holds, by name.
    pub fn doc_names(&mut self) -> Vec<String> {
        self.named_mut().into_iter().map(|(name, _)| name).collect()
    }

    /// Every document by name, for walking all of them.
    fn named_mut(&mut self) -> Vec<(String, &mut AutoCommit)> {
        let mut out = vec![("vault".to_string(), &mut self.vault)];
        out.extend(
            self.projects
                .iter_mut()
                .map(|(id, doc)| (format!("project/{id}"), doc)),
        );
        out.extend(
            self.pages
                .iter_mut()
                .map(|(id, doc)| (format!("page/{id}"), doc)),
        );
        out
    }

    /// The document called `name`, made empty if this copy hasn't got it yet.
    fn named(&mut self, name: &str) -> Result<&mut AutoCommit> {
        let fresh = self.doc();
        if name == "vault" {
            Ok(&mut self.vault)
        } else if let Some(id) = name.strip_prefix("project/") {
            Ok(self.projects.entry(id.to_string()).or_insert(fresh))
        } else if let Some(id) = name.strip_prefix("page/") {
            Ok(self.pages.entry(id.to_string()).or_insert(fresh))
        } else {
            Err(Error::Shape(format!("Unknown document {name}.")))
        }
    }

    /// Where every document is now, as hex change hashes: what to remember
    /// after sending, so the next send starts from here.
    pub fn heads(&mut self) -> BTreeMap<String, Vec<String>> {
        self.named_mut()
            .into_iter()
            .map(|(name, doc)| {
                (
                    name,
                    doc.get_heads().iter().map(ChangeHash::to_string).collect(),
                )
            })
            .collect()
    }

    /// This device's own changes since `since` (from [`Replica::heads`]), per
    /// document, each as length-prefixed Automerge change bytes. Changes from
    /// other devices are theirs to send, so they're left out.
    pub fn local_changes(
        &mut self,
        since: &BTreeMap<String, Vec<String>>,
    ) -> Result<Vec<(String, Vec<u8>)>> {
        let actor = self.actor.clone();
        let mut out = Vec::new();
        for (name, doc) in self.named_mut() {
            let heads = since
                .get(&name)
                .into_iter()
                .flatten()
                .map(|hash| {
                    hash.parse::<ChangeHash>()
                        .map_err(|_| Error::Shape(format!("{hash} isn't a change hash.")))
                })
                .collect::<Result<Vec<_>>>()?;
            let mut payload = Vec::new();
            for change in doc
                .get_changes(&heads)
                .into_iter()
                .filter(|change| *change.actor_id() == actor)
            {
                let bytes = change.raw_bytes();
                payload.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
                payload.extend_from_slice(bytes);
            }
            if !payload.is_empty() {
                out.push((name, payload));
            }
        }
        Ok(out)
    }

    /// Merge changes that arrived for document `name` from device `from`.
    /// Every change inside must be that device's own: a device can't pass off
    /// changes as another's.
    pub fn receive(&mut self, name: &str, from: &[u8], payload: &[u8]) -> Result<()> {
        let mut changes = Vec::new();
        let mut rest = payload;
        while !rest.is_empty() {
            let malformed = || Error::Shape("The changes in an envelope are cut short.".into());
            let length = u32::from_be_bytes(
                rest.get(..4)
                    .ok_or_else(malformed)?
                    .try_into()
                    .expect("4 bytes"),
            ) as usize;
            let bytes = rest.get(4..4 + length).ok_or_else(malformed)?;
            let change = Change::try_from(bytes)
                .map_err(|error| Error::Shape(format!("A change didn't load: {error}")))?;
            if change.actor_id().to_bytes() != from {
                return Err(Error::Envelope(envelope::EnvelopeError::BadSignature));
            }
            changes.push(change);
            rest = &rest[4 + length..];
        }
        let hashes: Vec<ChangeHash> = changes.iter().map(Change::hash).collect();
        let doc = self.named(name)?;
        let page = name.strip_prefix("page/").map(str::to_string);
        let mine = page.as_ref().map(|_| body_of(doc));
        doc.apply_changes(changes)?;
        if let (Some(page), Some(mine)) = (page, mine) {
            // Their text: the document as of their changes alone (those that
            // could be applied; some may wait for earlier ones).
            let applied: Vec<ChangeHash> = hashes
                .into_iter()
                .filter(|hash| doc.get_change_by_hash(hash).is_some())
                .collect();
            if !applied.is_empty() {
                let theirs = body_of(&doc.fork_at(&applied)?);
                let merged = body_of(doc);
                if mine != merged && theirs != merged && mine != theirs {
                    self.conflicts.push(PageConflict {
                        page,
                        from: from.to_vec(),
                        mine,
                        theirs,
                        merged,
                    });
                }
            }
        }
        Ok(())
    }
}
