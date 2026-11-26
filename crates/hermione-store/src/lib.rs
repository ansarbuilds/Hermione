//! Hermione's data folder, from Rust.
//!
//! The same contract as `Store` in `packages/core/src/store.ts`: named text
//! documents (`workspace` is `workspace.json`, `backups/workspace-2026-11-26`
//! is `backups/workspace-2026-11-26.json`) plus binary attachments in
//! `attachments/`.
//!
//! * Every write goes to a temporary file, is flushed to disk, renamed over
//!   the old file, and the folder is flushed too. A crash leaves the old
//!   file or the new one, never half of each.
//! * Before the first save of each day, the current `workspace` document is
//!   copied to `backups/`; the newest 14 daily copies are kept.
//! * One process at a time: opening a store takes a lock on `.lock` in the
//!   folder, held until the store is dropped.
//!
//! Undo history is an ordinary document (`undo`) written by the shared
//! TypeScript core, so every platform undoes the same way.

use std::fmt;
use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// The document that gets daily backups.
pub const MAIN_DOCUMENT: &str = "workspace";
/// How many daily backups to keep.
pub const KEEP_BACKUPS: usize = 14;

#[derive(Debug)]
pub enum Error {
    /// Another copy of Hermione has this folder open.
    Locked,
    /// A name or id with characters we don't allow (for example `..`).
    InvalidName(String),
    Io(io::Error),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Locked => write!(f, "Hermione's data is open in another window. Close it and try again."),
            Error::InvalidName(name) => write!(f, "Not a valid name: {name}"),
            Error::Io(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<io::Error> for Error {
    fn from(error: io::Error) -> Self {
        Error::Io(error)
    }
}

pub type Result<T> = std::result::Result<T, Error>;

fn is_part(part: &str) -> bool {
    !part.is_empty() && part != "." && part != ".." && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
}

/// Letters, digits, dots, dashes and underscores, with `/` between parts.
pub fn check_name(name: &str) -> Result<&str> {
    if name.split('/').all(is_part) {
        Ok(name)
    } else {
        Err(Error::InvalidName(name.to_string()))
    }
}

pub fn check_blob_id(id: &str) -> Result<&str> {
    if !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        Ok(id)
    } else {
        Err(Error::InvalidName(id.to_string()))
    }
}

/// Today's date in UTC as YYYY-MM-DD (the same day the TypeScript side uses).
pub fn utc_day(now: SystemTime) -> String {
    let days = now.duration_since(UNIX_EPOCH).map(|d| d.as_secs() / 86_400).unwrap_or(0) as i64;
    // Howard Hinnant's civil-from-days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
    format!("{year:04}-{month:02}-{day:02}")
}

fn is_daily_backup(file_name: &str) -> bool {
    // workspace-YYYY-MM-DD.json
    let Some(day) = file_name.strip_prefix("workspace-").and_then(|rest| rest.strip_suffix(".json")) else {
        return false;
    };
    day.len() == 10 && day.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() })
}

pub struct Store {
    root: PathBuf,
    _lock: File,
}

impl Store {
    /// Open (creating if needed) a data folder and take its lock.
    pub fn open(root: impl Into<PathBuf>) -> Result<Store> {
        let root = root.into();
        fs::create_dir_all(&root)?;
        let lock = OpenOptions::new().create(true).truncate(false).write(true).open(root.join(".lock"))?;
        match lock.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => return Err(Error::Locked),
            Err(TryLockError::Error(error)) => return Err(Error::Io(error)),
        }
        Ok(Store { root, _lock: lock })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn file(&self, name: &str) -> Result<PathBuf> {
        Ok(self.root.join(format!("{}.json", check_name(name)?)))
    }

    fn blob(&self, id: &str) -> Result<PathBuf> {
        Ok(self.root.join("attachments").join(check_blob_id(id)?))
    }

    pub fn read(&self, name: &str) -> Result<Option<String>> {
        match fs::read_to_string(self.file(name)?) {
            Ok(text) => Ok(Some(text)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    pub fn write(&self, name: &str, text: &str) -> Result<()> {
        let target = self.file(name)?;
        if name == MAIN_DOCUMENT {
            self.backup_today(SystemTime::now())?;
        }
        replace(&target, text.as_bytes())
    }

    pub fn remove(&self, name: &str) -> Result<()> {
        remove_if_present(&self.file(name)?)
    }

    /// Names of documents that start with `prefix`, sorted.
    pub fn list(&self, prefix: &str) -> Result<Vec<String>> {
        let folder = prefix.rfind('/').map(|at| &prefix[..at]).unwrap_or("");
        if !folder.is_empty() {
            check_name(folder)?;
        }
        let dir = if folder.is_empty() { self.root.clone() } else { self.root.join(folder) };
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error.into()),
        };
        let mut names = Vec::new();
        for entry in entries {
            let file_name = entry?.file_name();
            let Some(file_name) = file_name.to_str() else { continue };
            let Some(stem) = file_name.strip_suffix(".json") else { continue };
            let name = if folder.is_empty() { stem.to_string() } else { format!("{folder}/{stem}") };
            if name.starts_with(prefix) && check_name(&name).is_ok() {
                names.push(name);
            }
        }
        names.sort();
        Ok(names)
    }

    pub fn size(&self, name: &str) -> Result<Option<u64>> {
        match fs::metadata(self.file(name)?) {
            Ok(meta) => Ok(Some(meta.len())),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    pub fn read_blob(&self, id: &str) -> Result<Option<Vec<u8>>> {
        match fs::read(self.blob(id)?) {
            Ok(data) => Ok(Some(data)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    pub fn write_blob(&self, id: &str, data: &[u8]) -> Result<()> {
        replace(&self.blob(id)?, data)
    }

    pub fn remove_blob(&self, id: &str) -> Result<()> {
        remove_if_present(&self.blob(id)?)
    }

    /// Copy the main document into backups/ once per day and keep the newest 14.
    pub fn backup_today(&self, now: SystemTime) -> Result<()> {
        let source = self.file(MAIN_DOCUMENT)?;
        if !source.exists() {
            return Ok(());
        }
        let dir = self.root.join("backups");
        let target = dir.join(format!("workspace-{}.json", utc_day(now)));
        if target.exists() {
            return Ok(());
        }
        let data = fs::read(&source)?;
        replace(&target, &data)?;
        let mut days: Vec<String> = fs::read_dir(&dir)?
            .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
            .filter(|name| is_daily_backup(name))
            .collect();
        days.sort();
        let extra = days.len().saturating_sub(KEEP_BACKUPS);
        for old in &days[..extra] {
            remove_if_present(&dir.join(old))?;
        }
        Ok(())
    }
}

fn remove_if_present(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
    }
}

/// Write to a temporary file, flush it, rename it over `target`, flush the folder.
fn replace(target: &Path, data: &[u8]) -> Result<()> {
    let dir = target.parent().expect("a file inside the data folder");
    fs::create_dir_all(dir)?;
    let mut temp = target.as_os_str().to_owned();
    temp.push(".tmp");
    let temp = PathBuf::from(temp);
    {
        let mut file = File::create(&temp)?;
        file.write_all(data)?;
        file.sync_all()?;
    }
    fs::rename(&temp, target)?;
    // Make the rename itself durable. Not every system can sync a folder.
    if let Ok(folder) = File::open(dir) {
        let _ = folder.sync_all();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("hermione-store-{label}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn documents_round_trip_and_list_by_prefix() {
        let store = Store::open(temp_dir("docs")).unwrap();
        assert_eq!(store.read("workspace").unwrap(), None);
        store.write("undo", "{}").unwrap();
        store.write("backups/before-restore-1", "{\"a\":1}").unwrap();
        assert_eq!(store.read("undo").unwrap().as_deref(), Some("{}"));
        assert_eq!(store.size("backups/before-restore-1").unwrap(), Some(7));
        assert_eq!(store.list("backups/").unwrap(), vec!["backups/before-restore-1"]);
        assert_eq!(store.list("un").unwrap(), vec!["undo"]);
        store.remove("undo").unwrap();
        store.remove("undo").unwrap();
        assert_eq!(store.read("undo").unwrap(), None);
        assert!(!store.root().join("undo.json.tmp").exists());
    }

    #[test]
    fn names_that_leave_the_folder_are_refused() {
        let store = Store::open(temp_dir("names")).unwrap();
        for bad in ["../x", "a/../b", "", "a//b", "/abs", "a b"] {
            assert!(matches!(store.read(bad), Err(Error::InvalidName(_))), "{bad}");
        }
        assert!(matches!(store.read_blob("../x"), Err(Error::InvalidName(_))));
        assert!(matches!(store.list("../"), Err(Error::InvalidName(_))));
    }

    #[test]
    fn blobs_round_trip() {
        let store = Store::open(temp_dir("blobs")).unwrap();
        store.write_blob("file-1", &[1, 2, 3]).unwrap();
        assert_eq!(store.read_blob("file-1").unwrap(), Some(vec![1, 2, 3]));
        store.remove_blob("file-1").unwrap();
        assert_eq!(store.read_blob("file-1").unwrap(), None);
    }

    #[test]
    fn the_first_save_of_a_day_keeps_yesterdays_file() {
        let store = Store::open(temp_dir("backup")).unwrap();
        store.write("workspace", "one").unwrap();
        // No file existed before the first save, so nothing to back up.
        assert_eq!(store.list("backups/").unwrap(), Vec::<String>::new());
        store.write("workspace", "two").unwrap();
        let today = format!("backups/workspace-{}", utc_day(SystemTime::now()));
        assert_eq!(store.read(&today).unwrap().as_deref(), Some("one"));
        store.write("workspace", "three").unwrap();
        assert_eq!(store.read(&today).unwrap().as_deref(), Some("one"));
    }

    #[test]
    fn only_fourteen_daily_backups_are_kept() {
        let store = Store::open(temp_dir("prune")).unwrap();
        store.write("workspace", "x").unwrap();
        let start = UNIX_EPOCH + Duration::from_secs(20_000 * 86_400);
        for day in 0..20 {
            store.backup_today(start + Duration::from_secs(day * 86_400)).unwrap();
        }
        let days = store.list("backups/workspace-").unwrap();
        assert_eq!(days.len(), KEEP_BACKUPS);
        assert_eq!(days[0], format!("backups/workspace-{}", utc_day(start + Duration::from_secs(6 * 86_400))));
    }

    #[test]
    fn a_second_store_on_the_same_folder_is_refused() {
        let dir = temp_dir("lock");
        let first = Store::open(&dir).unwrap();
        assert!(matches!(Store::open(&dir), Err(Error::Locked)));
        drop(first);
        assert!(Store::open(&dir).is_ok());
    }

    #[test]
    fn days_match_the_calendar() {
        assert_eq!(utc_day(UNIX_EPOCH), "1970-01-01");
        assert_eq!(utc_day(UNIX_EPOCH + Duration::from_secs(1_795_651_200)), "2026-11-26");
        assert_eq!(utc_day(UNIX_EPOCH + Duration::from_secs(951_782_400)), "2000-02-29");
    }
}
