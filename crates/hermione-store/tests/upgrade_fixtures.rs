//! The data folders older Hermione versions wrote (packages/core/fixtures/upgrade)
//! open in this store, read back exactly as they are on disk, and are left
//! byte for byte as they were.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use hermione_store::Store;

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/core/fixtures/upgrade")
}

/// Every file under `root` by its path relative to it, except the store's own lock.
fn tree(root: &Path) -> BTreeMap<String, Vec<u8>> {
    fn walk(root: &Path, dir: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(root, &path, out);
            } else {
                let name = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
                if name != ".lock" {
                    out.insert(name, fs::read(&path).unwrap());
                }
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(root, root, &mut out);
    out
}

fn copy(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let path = entry.unwrap().path();
        let target = to.join(path.file_name().unwrap());
        if path.is_dir() {
            copy(&path, &target);
        } else {
            fs::copy(&path, &target).unwrap();
        }
    }
}

#[test]
fn every_old_folder_reads_back_unchanged() {
    let mut labels: Vec<_> = fs::read_dir(fixtures()).unwrap().map(|e| e.unwrap().path()).filter(|p| p.is_dir()).collect();
    labels.sort();
    assert!(labels.len() >= 7, "fixtures: {labels:?}");
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
    for source in labels {
        let label = source.file_name().unwrap().to_string_lossy().to_string();
        let dir = std::env::temp_dir().join(format!("hermione-upgrade-{label}-{}-{nanos}", std::process::id()));
        copy(&source, &dir);
        let before = tree(&dir);
        {
            let store = Store::open(&dir).unwrap();
            for (name, bytes) in &before {
                if let Some(id) = name.strip_prefix("attachments/") {
                    assert_eq!(store.read_blob(id).unwrap().as_deref(), Some(bytes.as_slice()), "{label}: {name}");
                } else {
                    let doc = name.strip_suffix(".json").unwrap();
                    let text = store.read(doc).unwrap().unwrap_or_else(|| panic!("{label}: {doc} missing"));
                    assert_eq!(text.as_bytes(), bytes.as_slice(), "{label}: {name}");
                    assert_eq!(store.size(doc).unwrap(), Some(bytes.len() as u64));
                }
            }
            let backups: Vec<String> = before.keys().filter(|n| n.starts_with("backups/")).map(|n| n.trim_end_matches(".json").to_string()).collect();
            assert_eq!(store.list("backups/").unwrap(), backups, "{label}");
        }
        assert_eq!(tree(&dir), before, "{label}: the folder changed");
        fs::remove_dir_all(&dir).unwrap();
    }
}
