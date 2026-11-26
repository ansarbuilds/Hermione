//! The Mac-only jobs the Node server used to do for the page (B11 in
//! docs/plan.md): saving files to Downloads, due-date reminders, comparing
//! versions with GitHub, and keeping the data in another folder.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_notification::NotificationExt;

use crate::net_commands::trusted_client;

/// A name with no folders in it, so a file can't be written anywhere but Downloads.
fn plain_name(name: &str) -> Result<&str, String> {
    let base = Path::new(name).file_name().and_then(|base| base.to_str()).unwrap_or("");
    if base.is_empty() || base != name || base.starts_with('.') {
        return Err("That file name can't be used.".into());
    }
    Ok(base)
}

/// `report.pdf`, then `report 2.pdf`, `report 3.pdf`… so nothing is overwritten.
fn free_path(folder: &Path, name: &str) -> PathBuf {
    let first = folder.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, format!(".{ext}")),
        _ => (name, String::new()),
    };
    (2..)
        .map(|n| folder.join(format!("{stem} {n}{ext}")))
        .find(|path| !path.exists())
        .expect("some number is free")
}

/// Save a file into ~/Downloads (the window can't download files itself) and
/// return its name there. `open` shows it in its usual app afterwards.
#[tauri::command]
#[specta::specta]
pub fn save_download(app: AppHandle, name: String, data: Vec<u8>, open: bool) -> Result<String, String> {
    let name = plain_name(&name)?;
    let folder = app.path().download_dir().map_err(|_| "Couldn't find your Downloads folder.".to_string())?;
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let path = free_path(&folder, name);
    std::fs::write(&path, data).map_err(|error| format!("Couldn't save to Downloads: {error}"))?;
    if open {
        crate::open_external(&path.to_string_lossy());
    }
    Ok(path.file_name().map(|base| base.to_string_lossy().into_owned()).unwrap_or_default())
}

// ---------------------------------------------------------------- reminders

/// An open issue assigned to you that is due today or late.
#[derive(Deserialize, Type)]
pub struct DueItem {
    pub id: String,
    pub key: String,
    pub summary: String,
    pub overdue: bool,
}

/// Show a notification for each item, once per issue per day.
pub fn show_due(app: &AppHandle, items: Vec<DueItem>) {
    let today = crate::chrono_day();
    let notified = app.state::<crate::Notified>();
    let Ok(mut seen) = notified.0.lock() else { return };
    for item in items {
        if !seen.insert(format!("{today}:{}", item.id)) {
            continue;
        }
        let title = if item.overdue { format!("{} is overdue", item.key) } else { format!("{} is due today", item.key) };
        let _ = app.notification().builder().title(title).body(item.summary).show();
    }
}

/// The page works out what's due (the shared core reads the data) and Rust shows it.
#[tauri::command]
#[specta::specta]
pub fn remind_due(app: AppHandle, items: Vec<DueItem>) {
    show_due(&app, items);
}

// ---------------------------------------------------------------- updates

#[derive(Serialize, Type)]
pub struct UpdateInfo {
    pub available: bool,
    pub current: String,
    pub latest: Option<String>,
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(optional)]
    pub reason: Option<String>,
}

fn newer(a: &str, b: &str) -> bool {
    let parts = |text: &str| -> Vec<u64> { text.trim_start_matches('v').split('.').map(|part| part.parse().unwrap_or(0)).collect() };
    let (pa, pb) = (parts(a), parts(b));
    for i in 0..3 {
        let (x, y) = (pa.get(i).copied().unwrap_or(0), pb.get(i).copied().unwrap_or(0));
        if x != y {
            return x > y;
        }
    }
    false
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
}

/// Compare this build with the latest GitHub release (used when the build has no updater key).
#[tauri::command]
#[specta::specta]
pub async fn update_info(app: AppHandle) -> UpdateInfo {
    let current = app.package_info().version.to_string();
    let offline = |current: String| UpdateInfo { available: false, current, latest: None, url: None, reason: Some("Couldn't reach GitHub to check for updates.".into()) };
    let Ok(client) = trusted_client(Some(Duration::from_secs(10))) else { return offline(current) };
    let response = client
        .get("https://api.github.com/repos/ansarbuilds/Hermione/releases/latest")
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", "Hermione-desktop")
        .send()
        .await;
    let Ok(response) = response else { return offline(current) };
    if response.status().as_u16() == 404 {
        let reason = format!("No published release to compare with yet. You have {current}.");
        return UpdateInfo { available: false, current, latest: None, url: None, reason: Some(reason) };
    }
    match response.json::<Release>().await {
        Ok(release) => UpdateInfo {
            available: newer(&release.tag_name, &current),
            latest: Some(release.tag_name.trim_start_matches('v').to_string()),
            url: Some(release.html_url),
            current,
            reason: None,
        },
        Err(_) => offline(current),
    }
}

// ---------------------------------------------------------------- data folder

/// Where the data is kept now.
#[tauri::command]
#[specta::specta]
pub fn data_folder(app: AppHandle) -> Result<String, String> {
    crate::data_dir(&app).map(|dir| dir.to_string_lossy().into_owned()).ok_or_else(|| "Hermione couldn't find its data folder.".into())
}

#[derive(Serialize, Type)]
pub struct MovedFolder {
    pub folder: String,
    /// A workspace was already there (from another Mac, say), so it is used as is.
    pub reused: bool,
}

fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_dir() {
        std::fs::create_dir_all(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy_tree(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        std::fs::copy(from, to).map(|_| ())
    }
}

fn expand_home(app: &AppHandle, target: &str) -> Option<PathBuf> {
    let target = target.trim();
    if target == "~" || target.starts_with("~/") {
        let home = app.path().home_dir().ok()?;
        return Some(home.join(target.trim_start_matches('~').trim_start_matches('/')));
    }
    Some(PathBuf::from(target))
}

/// Keep the data in another folder (an iCloud Drive folder, say) from the next
/// launch. Copies the current files there unless a workspace is already there.
#[tauri::command]
#[specta::specta]
pub fn data_folder_move(app: AppHandle, store: State<'_, crate::store_commands::DataStore>, target: String) -> Result<MovedFolder, String> {
    let folder = expand_home(&app, &target).filter(|path| path.is_absolute() && path.parent().is_some()).ok_or("Pick a full folder path.")?;
    std::fs::create_dir_all(&folder).map_err(|error| format!("Couldn't make that folder: {error}"))?;
    let current = crate::data_dir(&app).ok_or("Hermione couldn't find its data folder.")?;
    let reused = folder.join("workspace.json").exists();
    let same = folder.canonicalize().ok() == current.canonicalize().ok();
    if !same && !reused {
        // Hold the store so nothing is written while the files are copied.
        let _guard = store.0.lock();
        for name in ["workspace.json", "undo.json", "backups", "attachments"] {
            let from = current.join(name);
            if from.exists() {
                copy_tree(&from, &folder.join(name)).map_err(|error| format!("Couldn't copy {name}: {error}"))?;
            }
        }
    }
    write_location(&app, &serde_json::json!({ "path": folder.to_string_lossy() }))?;
    Ok(MovedFolder { folder: folder.to_string_lossy().into_owned(), reused })
}

/// Go back to the standard folder from the next launch.
#[tauri::command]
#[specta::specta]
pub fn data_folder_default(app: AppHandle) -> Result<(), String> {
    write_location(&app, &serde_json::json!({}))
}

fn write_location(app: &AppHandle, value: &serde_json::Value) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&base).map_err(|error| error.to_string())?;
    std::fs::write(base.join("location.json"), value.to_string()).map_err(|error| format!("Couldn't save the folder choice: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_names_stay_in_downloads() {
        assert!(plain_name("backup.json").is_ok());
        for bad in ["", "../x", "a/b.txt", "/etc/passwd", ".zshrc"] {
            assert!(plain_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn taken_names_get_a_number() {
        let dir = std::env::temp_dir().join(format!("hermione-free-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.csv"), "").unwrap();
        assert_eq!(free_path(&dir, "a.csv"), dir.join("a 2.csv"));
        assert_eq!(free_path(&dir, "b.csv"), dir.join("b.csv"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn versions_compare_by_number() {
        assert!(newer("v0.10.0", "0.9.3"));
        assert!(!newer("v0.2.0", "0.2.0"));
        assert!(!newer("0.1.9", "0.2.0"));
    }
}
