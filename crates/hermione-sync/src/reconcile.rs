//! Writing JSON into an Automerge document, and reading it back.
//!
//! Writing touches only what differs: an unchanged field is never put again,
//! so it can't override what another device changed in it meanwhile.

use std::cmp::Ordering;

use automerge::ObjId as ExId;
use automerge::{
    transaction::Transactable, AutoCommit, ObjType, ReadDoc, ScalarValue, Value as AmValue, ROOT,
};
use serde_json::{Map, Number, Value};

use crate::schema::{self, Doc, Shape};
use crate::Result;

/// What a document holds at one key, owned so the document can be changed after.
enum Held {
    Nothing,
    Object(ObjType, ExId),
    Scalar(ScalarValue),
}

fn held(doc: &AutoCommit, obj: &ExId, key: &str) -> Result<Held> {
    Ok(match doc.get(obj, key)? {
        None => Held::Nothing,
        Some((AmValue::Object(kind), id)) => Held::Object(kind, id),
        Some((AmValue::Scalar(value), _)) => Held::Scalar(value.into_owned()),
    })
}

/// Reconcile a whole document with `value` and commit. True when anything changed.
/// Reconcile one top-level field and commit. True when anything changed.
pub fn field(doc: &mut AutoCommit, key: &str, value: &Value, kind: Doc) -> Result<bool> {
    update(doc, &ROOT, key, value, kind, &mut Vec::new())?;
    let changed = doc.pending_ops() > 0;
    doc.commit();
    Ok(changed)
}

pub fn root(doc: &mut AutoCommit, value: &Map<String, Value>, kind: Doc) -> Result<bool> {
    map(doc, &ROOT, value, kind, &mut Vec::new())?;
    let changed = doc.pending_ops() > 0;
    doc.commit();
    Ok(changed)
}

fn map(
    doc: &mut AutoCommit,
    obj: &ExId,
    value: &Map<String, Value>,
    kind: Doc,
    path: &mut Vec<String>,
) -> Result<()> {
    for (key, item) in value {
        update(doc, obj, key, item, kind, path)?;
    }
    let gone: Vec<String> = doc
        .keys(obj)
        .filter(|key| !value.contains_key(key))
        .collect();
    for key in gone {
        doc.delete(obj, key.as_str())?;
    }
    Ok(())
}

/// The map at `key`, made if it isn't one already.
fn child_map(doc: &mut AutoCommit, obj: &ExId, key: &str, current: Held) -> Result<ExId> {
    Ok(match current {
        Held::Object(ObjType::Map, id) => id,
        _ => doc.put_object(obj, key, ObjType::Map)?,
    })
}

fn update(
    doc: &mut AutoCommit,
    obj: &ExId,
    key: &str,
    value: &Value,
    kind: Doc,
    path: &mut Vec<String>,
) -> Result<()> {
    path.push(key.to_string());
    let current = held(doc, obj, key)?;
    match value {
        Value::String(text) if schema::is_text(kind, path) => match current {
            Held::Object(ObjType::Text, id) => {
                if doc.text(&id)? != *text {
                    doc.update_text(&id, text)?;
                }
            }
            _ => {
                let id = doc.put_object(obj, key, ObjType::Text)?;
                doc.splice_text(&id, 0, 0, text)?;
            }
        },
        Value::Object(fields) => {
            let id = child_map(doc, obj, key, current)?;
            map(doc, &id, fields, kind, path)?;
        }
        Value::Array(items) => match schema::list(kind, path) {
            Shape::Keyed { key: key_of, .. } => {
                let mut keyed = Map::new();
                for (index, item) in items.iter().enumerate() {
                    keyed.insert(
                        key_of(item).unwrap_or_else(|| format!("#{index}")),
                        item.clone(),
                    );
                }
                let id = child_map(doc, obj, key, current)?;
                map(doc, &id, &keyed, kind, path)?;
            }
            Shape::Set => {
                let id = child_map(doc, obj, key, current)?;
                set(doc, &id, items)?;
            }
            Shape::Whole => {
                let same = match &current {
                    Held::Object(ObjType::List, id) => to_json(doc, id, kind, path) == *value,
                    _ => false,
                };
                if !same {
                    let id = doc.put_object(obj, key, ObjType::List)?;
                    fill(doc, &id, items, kind, path)?;
                }
            }
        },
        scalar => {
            let new = to_scalar(scalar);
            let same = matches!(&current, Held::Scalar(old) if same_scalar(old, &new));
            if !same {
                doc.put(obj, key, new)?;
            }
        }
    }
    path.pop();
    Ok(())
}

fn set_name(item: &Value) -> String {
    item.as_str()
        .map(str::to_string)
        .unwrap_or_else(|| item.to_string())
}

/// A set is name → the position it was first added at. Names already there keep theirs.
fn set(doc: &mut AutoCommit, obj: &ExId, items: &[Value]) -> Result<()> {
    let names: Vec<String> = items.iter().map(set_name).collect();
    let mut next = doc
        .keys(obj)
        .filter_map(|key| match doc.get(obj, key.as_str()) {
            Ok(Some((AmValue::Scalar(value), _))) => value.as_i64(),
            _ => None,
        })
        .max()
        .map_or(0, |top| top + 1);
    for name in &names {
        if doc.get(obj, name.as_str())?.is_none() {
            doc.put(obj, name.as_str(), next)?;
            next += 1;
        }
    }
    let gone: Vec<String> = doc.keys(obj).filter(|key| !names.contains(key)).collect();
    for key in gone {
        doc.delete(obj, key.as_str())?;
    }
    Ok(())
}

/// Fill a list just made.
fn fill(
    doc: &mut AutoCommit,
    list: &ExId,
    items: &[Value],
    kind: Doc,
    path: &mut Vec<String>,
) -> Result<()> {
    for (index, item) in items.iter().enumerate() {
        path.push(index.to_string());
        match item {
            Value::Object(fields) => {
                let id = doc.insert_object(list, index, ObjType::Map)?;
                map(doc, &id, fields, kind, path)?;
            }
            Value::Array(inner) => {
                let id = doc.insert_object(list, index, ObjType::List)?;
                fill(doc, &id, inner, kind, path)?;
            }
            scalar => doc.insert(list, index, to_scalar(scalar))?,
        }
        path.pop();
    }
    Ok(())
}

fn to_scalar(value: &Value) -> ScalarValue {
    match value {
        Value::Bool(flag) => ScalarValue::Boolean(*flag),
        Value::Number(number) => match number.as_i64() {
            Some(int) => ScalarValue::Int(int),
            None => match number.as_u64() {
                Some(uint) => ScalarValue::Uint(uint),
                None => ScalarValue::F64(number.as_f64().unwrap_or(0.0)),
            },
        },
        Value::String(text) => ScalarValue::Str(text.as_str().into()),
        _ => ScalarValue::Null,
    }
}

fn number(value: &ScalarValue) -> Option<f64> {
    match value {
        ScalarValue::Int(_) | ScalarValue::Uint(_) | ScalarValue::F64(_) => value.as_f64(),
        _ => None,
    }
}

/// 3 and 3.0 are the same number; anything else compares as it is.
fn same_scalar(old: &ScalarValue, new: &ScalarValue) -> bool {
    match (number(old), number(new)) {
        (Some(a), Some(b)) => a == b,
        _ => old == new,
    }
}

fn scalar_json(value: &ScalarValue) -> Value {
    match value {
        ScalarValue::Str(text) => Value::String(text.to_string()),
        ScalarValue::Int(int) => Value::from(*int),
        ScalarValue::Uint(uint) => Value::from(*uint),
        ScalarValue::F64(float) => Number::from_f64(*float).map_or(Value::Null, Value::Number),
        ScalarValue::Boolean(flag) => Value::Bool(*flag),
        ScalarValue::Counter(_) | ScalarValue::Timestamp(_) => {
            value.as_i64().map_or(Value::Null, Value::from)
        }
        _ => Value::Null,
    }
}

fn order_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// The JSON a document object holds, with keyed lists and sets read back as arrays.
pub fn to_json(doc: &AutoCommit, obj: &ExId, kind: Doc, path: &mut Vec<String>) -> Value {
    let read = |doc: &AutoCommit,
                value: AmValue<'_>,
                id: ExId,
                segment: String,
                path: &mut Vec<String>| match value {
        AmValue::Object(_) => {
            path.push(segment);
            let out = to_json(doc, &id, kind, path);
            path.pop();
            out
        }
        AmValue::Scalar(scalar) => scalar_json(&scalar),
    };
    match doc.object_type(obj) {
        Ok(ObjType::Text) => Value::String(doc.text(obj).unwrap_or_default()),
        Ok(ObjType::List) => {
            let mut out = Vec::new();
            for index in 0..doc.length(obj) {
                if let Ok(Some((value, id))) = doc.get(obj, index) {
                    out.push(read(doc, value, id, index.to_string(), path));
                }
            }
            Value::Array(out)
        }
        Ok(_) => {
            let mut entries: Vec<(String, Value)> = Vec::new();
            for key in doc.keys(obj) {
                if let Ok(Some((value, id))) = doc.get(obj, key.as_str()) {
                    let item = read(doc, value, id, key.clone(), path);
                    entries.push((key, item));
                }
            }
            match schema::list(kind, path) {
                Shape::Keyed { order, .. } => {
                    let rank = |(key, item): &(String, Value)| {
                        (
                            item.get(order).map(order_text).unwrap_or_default(),
                            key.clone(),
                        )
                    };
                    entries.sort_by_key(rank);
                    Value::Array(entries.into_iter().map(|(_, item)| item).collect())
                }
                Shape::Set => {
                    entries.sort_by(|(a_key, a), (b_key, b)| match a.as_i64().cmp(&b.as_i64()) {
                        Ordering::Equal => a_key.cmp(b_key),
                        other => other,
                    });
                    Value::Array(
                        entries
                            .into_iter()
                            .map(|(key, _)| Value::String(key))
                            .collect(),
                    )
                }
                Shape::Whole => Value::Object(entries.into_iter().collect()),
            }
        }
        Err(_) => Value::Null,
    }
}
