//! The Mac-only jobs the Node server used to do for the page (B11 in
//! docs/plan.md): saving files to Downloads, due-date reminders, comparing
//! versions with GitHub, and keeping the data in another folder.

use std::path::{Path, PathBuf};
use std::process::Command;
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

/// Open the Mac print dialog for the window, where "Save as PDF" lives (C36).
/// The page's own window.print() does nothing in the desktop window.
#[tauri::command]
#[specta::specta]
pub fn print_page(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(desktop)]
    {
        window.print().map_err(|error| format!("Couldn't open the print dialog: {error}"))
    }
    #[cfg(mobile)]
    {
        let _ = window;
        Err("Printing isn't available on mobile yet.".into())
    }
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

fn ensure_notification_permission(app: &AppHandle) {
    use tauri::plugin::PermissionState;
    use tauri_plugin_notification::NotificationExt;
    if let Ok(state) = app.notification().permission_state() {
        if matches!(state, PermissionState::Prompt | PermissionState::PromptWithRationale) {
            let _ = app.notification().request_permission();
        }
    }
}

/// Show a notification for each item, once per issue per day.
pub fn show_due(app: &AppHandle, items: Vec<DueItem>) {
    if items.is_empty() {
        return;
    }
    ensure_notification_permission(app);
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

/// The opt-in daily digest (C43): one notification about the day. The page
/// decides when (once a day, after the hour the person picked) and what it says.
#[tauri::command]
#[specta::specta]
pub fn notify_digest(app: AppHandle, title: String, body: String) -> Result<(), String> {
    ensure_notification_permission(&app);
    let title: String = title.chars().take(120).collect();
    let body: String = body.chars().take(400).collect();
    app.notification().builder().title(title).body(body).show().map_err(|error| error.to_string())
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

// ---------------------------------------------------------------- diagnostics

/// Hermione's own log: errors and a few lifecycle events, never project content.
fn log_file(app: &AppHandle) -> Option<PathBuf> {
    crate::data_dir(app).map(|dir| dir.join("logs").join("hermione.log"))
}

const LOG_LIMIT: u64 = 512 * 1024;

/// Replace the home folder and licence keys, so logs are safe to share.
fn scrub(app: &AppHandle, text: &str) -> String {
    let home = app.path().home_dir().map(|home| home.to_string_lossy().into_owned()).unwrap_or_default();
    scrub_text(text, &home)
}

fn scrub_text(text: &str, home: &str) -> String {
    let text = if home.is_empty() { text.to_string() } else { text.replace(home, "~") };
    let mut out = String::with_capacity(text.len());
    let mut rest = text.as_str();
    while let Some(start) = rest.find("HERMIONE-") {
        out.push_str(&rest[..start]);
        let key = &rest[start..];
        let end = key.find(|c: char| c.is_whitespace() || c == '"' || c == '\'').unwrap_or(key.len());
        out.push_str(if key[..end].contains('.') { "HERMIONE-…" } else { &key[..end] });
        rest = &key[end..];
    }
    out.push_str(rest);
    out
}

/// Add a line to the log, keeping it under 512 KB.
#[tauri::command]
#[specta::specta]
pub fn log_append(app: AppHandle, level: String, place: String, message: String) {
    let Some(file) = log_file(&app) else { return };
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let level = if level == "error" { "ERROR" } else { "INFO" };
    let message: String = scrub(&app, &message).split_whitespace().collect::<Vec<_>>().join(" ").chars().take(600).collect();
    let now = time_now();
    let line = format!("{now} {level} [{}] {message}\n", place.chars().take(60).collect::<String>());
    use std::io::Write;
    if let Ok(mut out) = std::fs::OpenOptions::new().create(true).append(true).open(&file) {
        let _ = out.write_all(line.as_bytes());
    }
    if std::fs::metadata(&file).map(|meta| meta.len() > LOG_LIMIT).unwrap_or(false) {
        if let Ok(text) = std::fs::read_to_string(&file) {
            let keep = &text[text.len() - (LOG_LIMIT as usize / 2).min(text.len())..];
            let keep = keep.split_once('\n').map_or(keep, |(_, rest)| rest);
            let _ = std::fs::write(&file, keep);
        }
    }
}

/// The last lines of the log.
#[tauri::command]
#[specta::specta]
pub fn log_recent(app: AppHandle, lines: u32) -> Vec<String> {
    let Some(text) = log_file(&app).and_then(|file| std::fs::read_to_string(file).ok()) else { return Vec::new() };
    let all: Vec<&str> = text.lines().filter(|line| !line.is_empty()).collect();
    all[all.len().saturating_sub(lines as usize)..].iter().map(|line| line.to_string()).collect()
}

/// UTC time as 2026-11-26T09:30:00Z, without a date library.
fn time_now() -> String {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rest) = (secs / 86_400, secs % 86_400);
    // Days to a civil date (Howard Hinnant's algorithm).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", rest / 3600, rest % 3600 / 60, rest % 60)
}

/// The machine, for the diagnostics report. No names, paths outside the home folder are kept.
#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub version: String,
    pub system: String,
    pub data_folder: String,
    pub free_disk: String,
    pub runtime: String,
    /// The bundled llama.cpp release, when there is one.
    pub runtime_version: Option<String>,
}

fn command_text(program: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(program).args(args).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!text.is_empty()).then_some(text)
}

#[tauri::command]
#[specta::specta]
pub fn system_info(app: AppHandle) -> SystemInfo {
    let os = if cfg!(target_os = "macos") {
        format!("macOS {}", command_text("/usr/bin/sw_vers", &["-productVersion"]).unwrap_or_else(|| "unknown".into()))
    } else {
        std::env::consts::OS.to_string()
    };
    let cpu = command_text("/usr/sbin/sysctl", &["-n", "machdep.cpu.brand_string"]).unwrap_or_else(|| "unknown CPU".into());
    let memory = crate::models::memory_gb().map_or("unknown memory".into(), |gb| format!("{} GB memory", gb.round()));
    let folder = crate::data_dir(&app).unwrap_or_default();
    SystemInfo {
        version: app.package_info().version.to_string(),
        system: format!("{os} {}, {cpu}, {memory}", std::env::consts::ARCH),
        data_folder: scrub(&app, &folder.to_string_lossy()),
        free_disk: crate::models::free_disk_gb(&folder).map_or("unknown".into(), |gb| format!("{gb} GB")),
        runtime: match crate::models::find_runtime(&app) {
            Some((_, source)) => serde_json::to_value(source).ok().and_then(|value| value.as_str().map(str::to_string)).unwrap_or_default(),
            None => "not found".into(),
        },
        runtime_version: app
            .path()
            .resource_dir()
            .ok()
            .and_then(|dir| std::fs::read_to_string(dir.join("llama").join("VERSION")).ok())
            .map(|text| text.trim().to_string())
            .filter(|text| !text.is_empty()),
    }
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
    fn logs_hide_home_and_licence_keys() {
        let line = scrub_text("saved /Users/ada/x.json with HERMIONE-abc.def and HERMIONE-AI", "/Users/ada");
        assert_eq!(line, "saved ~/x.json with HERMIONE-… and HERMIONE-AI");
    }

    #[test]
    fn log_times_are_utc_dates() {
        let now = time_now();
        assert_eq!(now.len(), 20, "{now}");
        assert!(now.starts_with("20") && now.ends_with('Z'), "{now}");
    }

    #[test]
    fn versions_compare_by_number() {
        assert!(newer("v0.10.0", "0.9.3"));
        assert!(!newer("v0.2.0", "0.2.0"));
        assert!(!newer("0.1.9", "0.2.0"));
    }
}
