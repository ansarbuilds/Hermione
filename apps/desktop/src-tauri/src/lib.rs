use std::collections::HashSet;
use std::path::PathBuf;
#[cfg(desktop)]
use std::process::Command;
use std::sync::Mutex;

use serde::Deserialize;
#[cfg(desktop)]
use serde::Serialize;
#[cfg(desktop)]
use tauri::menu::{AboutMetadata, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(desktop)]
use tauri::{LogicalPosition, PhysicalPosition, PhysicalSize, WindowEvent};
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

mod bridge;
mod desktop_commands;
mod keychain;
mod models;
mod net_commands;
mod spotlight;
mod store_commands;
mod sync_commands;

const USER_AGENT: &str = concat!(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Hermione/",
    env!("CARGO_PKG_VERSION"),
    " Tauri"
);

pub(crate) struct Notified(pub(crate) Mutex<HashSet<String>>);

#[cfg(desktop)]
#[derive(Serialize, Deserialize, Default, Clone, Copy)]
struct WindowState {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

#[derive(Deserialize)]
struct Location {
    path: String,
}

/// The updater's public key, set when the release build is made (see docs/desktop-release.md).
/// Without it, "Check for Updates…" compares versions with GitHub and links to the download.
#[cfg(desktop)]
const UPDATER_PUBKEY: Option<&str> = option_env!("HERMIONE_UPDATER_PUBKEY");
#[cfg(desktop)]
const UPDATER_ENDPOINT: &str = "https://github.com/ansarbuilds/Hermione/releases/latest/download/latest.json";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let commands = store_commands::builder();
    let mut builder = tauri::Builder::default().invoke_handler(commands.invoke_handler());
    #[cfg(desktop)]
    if let Some(key) = UPDATER_PUBKEY.filter(|key| !key.trim().is_empty()) {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(key.trim()).build());
    }
    builder = builder
        .manage(Notified(Mutex::new(HashSet::new())))
        .manage(store_commands::DataStore::default())
        .manage(models::Models::default())
        .manage(sync_commands::Sync::default())
        .manage(bridge::Bridge::default())
        .plugin(tauri_plugin_notification::init());
    #[cfg(desktop)]
    {
        builder = builder
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, shortcut, event| {
                        if event.state() == ShortcutState::Pressed
                            && shortcut.matches(Modifiers::SUPER | Modifiers::SHIFT, Code::Space)
                        {
                            open_capture(app);
                        }
                    })
                    .build(),
            )
            .on_menu_event(|app, event| on_menu(app, event.id().as_ref()));
    }
    builder
        .setup(|app| {
            let handle = app.handle().clone();
            build_main_window(&handle)?;
            sync_commands::start(&handle);
            #[cfg(desktop)]
            {
                bridge::start(&handle);
                spotlight::install(&handle);
                build_menu(&handle)?;
                build_tray(&handle)?;
                let quick = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Space);
                let _ = app.global_shortcut().register(quick);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Hermione failed to start")
        .run(|app, event| {
            #[cfg(desktop)]
            if matches!(event, RunEvent::ExitRequested { .. }) {
                save_state(app);
            }
            if matches!(event, RunEvent::Exit) {
                if let Some(models) = app.try_state::<models::Models>() {
                    models.stop();
                }
            }
        });
}

// ------------------------------------------------------------------ windows

#[cfg(desktop)]
fn state_file(app: &AppHandle) -> Option<PathBuf> {
    let dir = std::env::var_os("HERMIONE_DATA_DIR").filter(|dir| !dir.is_empty()).map(PathBuf::from);
    dir.or_else(|| app.path().app_data_dir().ok()).map(|dir| dir.join("window.json"))
}

#[cfg(desktop)]
fn saved_state(app: &AppHandle) -> Option<WindowState> {
    let text = std::fs::read_to_string(state_file(app)?).ok()?;
    serde_json::from_str(&text).ok()
}

#[cfg(desktop)]
fn save_state(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else { return };
    let state = WindowState {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
        maximized: window.is_maximized().unwrap_or(false),
    };
    if let (Some(file), Ok(text)) = (state_file(app), serde_json::to_string(&state)) {
        if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(file, text);
    }
}

/// Links to other sites open in the default browser, never inside the app.
fn allow_navigation(url: &Url) -> bool {
    match url.scheme() {
        "http" | "https" => {
            let local = matches!(url.host_str(), Some("127.0.0.1") | Some("localhost") | Some("tauri.localhost"));
            if !local {
                let _ = open_external(url.as_str());
            }
            local
        }
        "mailto" => {
            let _ = open_external(url.as_str());
            false
        }
        // The app's own pages (tauri://localhost on the Mac), blank frames, and
        // blobs the app made. Anything else (file:, data:, other apps' schemes)
        // never loads inside the window (Q4).
        "tauri" | "about" | "blob" => true,
        _ => false,
    }
}

/// A page of the app (apps/app). It is bundled inside, so it opens straight
/// away; any path without a file falls back to its index.html, and its router
/// takes over. In development the Vite dev server serves it.
fn page(path: &str) -> WebviewUrl {
    if cfg!(debug_assertions) {
        WebviewUrl::External(format!("http://localhost:5173/{path}").parse().expect("valid dev URL"))
    } else {
        WebviewUrl::App(path.into())
    }
}

#[cfg(desktop)]
fn build_main_window(app: &AppHandle) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(app, "main", page("app"))
        .title("Hermione")
        .inner_size(1280.0, 840.0)
        .min_inner_size(960.0, 640.0)
        .resizable(true)
        .user_agent(USER_AGENT)
        .on_navigation({
            let handle = app.clone();
            move |url| {
                // The "Restart now" button on the update toast goes here.
                if url.path() == "/__hermione/restart" {
                    restart(&handle);
                    return false;
                }
                allow_navigation(url)
            }
        });
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(LogicalPosition::new(16.0, 22.0))
            // The bridge (MCP apps, git hooks) is answered by this page. WebKit suspends a
            // minimized or hidden page, which left those requests waiting until it was shown.
            .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled);
    }
    let state = saved_state(app);
    if state.is_some() {
        builder = builder.visible(false);
    }
    let window = builder.build()?;
    if let Some(state) = state {
        // Only restore a position that is still on a connected screen.
        let on_screen = window.available_monitors().unwrap_or_default().iter().any(|monitor| {
            let p = monitor.position();
            let s = monitor.size();
            state.x >= p.x - 50 && state.y >= p.y - 50 && state.x < p.x + s.width as i32 && state.y < p.y + s.height as i32
        });
        let _ = window.set_size(PhysicalSize::new(state.width.max(960), state.height.max(640)));
        if on_screen {
            let _ = window.set_position(PhysicalPosition::new(state.x, state.y));
        }
        if state.maximized {
            let _ = window.maximize();
        }
        let _ = window.show();
    }
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
            save_state(&handle);
        }
    });
    Ok(())
}

#[cfg(mobile)]
fn build_main_window(app: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, "main", page("app"))
        .user_agent(USER_AGENT)
        .on_navigation(|url| allow_navigation(url))
        .build()?;
    Ok(())
}

/// A small window for jotting down an issue from anywhere (Shift-Cmd-Space).
#[cfg(desktop)]
fn open_capture(app: &AppHandle) {
    if let Some(existing) = app.get_webview_window("capture") {
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }
    let handle = app.clone();
    let built = WebviewWindowBuilder::new(app, "capture", page("capture"))
        .title("Quick capture")
        .inner_size(520.0, 300.0)
        .resizable(false)
        .always_on_top(true)
        .center()
        .user_agent(USER_AGENT)
        .on_navigation(move |url| {
            // The page goes to /capture/done after saving; that closes the window.
            if url.path() == "/capture/done" {
                if let Some(window) = handle.get_webview_window("capture") {
                    let _ = window.close();
                }
                if let Some(main) = handle.get_webview_window("main") {
                    let _ = main.eval("window.hermione && window.hermione.run('refresh')");
                }
                return false;
            }
            allow_navigation(url)
        })
        .build();
    if let Ok(window) = built {
        let _ = window.set_focus();
    }
}

// ------------------------------------------------------------------ menu

#[cfg(desktop)]
fn build_menu(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, text: &str, accelerator: Option<&str>| {
        let mut builder = MenuItemBuilder::with_id(id, text);
        if let Some(keys) = accelerator {
            builder = builder.accelerator(keys);
        }
        builder.build(app)
    };
    let about = AboutMetadata {
        name: Some("Hermione".into()),
        version: Some(app.package_info().version.to_string()),
        comments: Some("A personal workspace for issues, sprints and the pages that explain them.".into()),
        license: Some("Apache-2.0".into()),
        ..Default::default()
    };
    let app_menu = SubmenuBuilder::new(app, "Hermione")
        .about(Some(about))
        .separator()
        .item(&item("settings", "Settings…", Some("CmdOrCtrl+,"))?)
        .item(&item("updates", "Check for Updates…", None)?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&item("new-issue", "New Issue", Some("CmdOrCtrl+N"))?)
        .item(&item("new-page", "New Page", Some("CmdOrCtrl+Shift+N"))?)
        .item(&item("new-project", "New Project…", None)?)
        .separator()
        .item(&item("capture", "Quick Capture", Some("CmdOrCtrl+Shift+Space"))?)
        .separator()
        .item(&item("export", "Export Everything…", None)?)
        .item(&item("data-folder", "Show Data Folder", None)?)
        .separator()
        .close_window()
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&item("app-undo", "Undo Last Change", Some("CmdOrCtrl+Alt+Z"))?)
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&item("go:", "Home", Some("CmdOrCtrl+1"))?)
        .item(&item("go:board", "Board", Some("CmdOrCtrl+2"))?)
        .item(&item("go:backlog", "Backlog", Some("CmdOrCtrl+3"))?)
        .item(&item("go:issues", "Issues", Some("CmdOrCtrl+4"))?)
        .item(&item("go:sprints", "Sprints", Some("CmdOrCtrl+5"))?)
        .item(&item("go:pages", "Pages", Some("CmdOrCtrl+6"))?)
        .item(&item("go:inbox", "Inbox", Some("CmdOrCtrl+7"))?)
        .separator()
        .item(&item("palette", "Search…", Some("CmdOrCtrl+K"))?)
        .item(&item("sidebar", "Toggle Sidebar", Some("CmdOrCtrl+\\"))?)
        .separator()
        .item(&item("back", "Back", Some("CmdOrCtrl+["))?)
        .item(&item("forward", "Forward", Some("CmdOrCtrl+]"))?)
        .item(&item("reload", "Reload", Some("CmdOrCtrl+R"))?)
        .separator()
        .fullscreen()
        .build()?;
    let window = SubmenuBuilder::new(app, "Window").minimize().maximize().separator().close_window().build()?;
    let help = SubmenuBuilder::new(app, "Help")
        .item(&item("shortcuts", "Keyboard Shortcuts", Some("CmdOrCtrl+/"))?)
        .item(&item("github", "Hermione on GitHub", None)?)
        .build()?;
    let menu = MenuBuilder::new(app).items(&[&app_menu, &file, &edit, &view, &window, &help]).build()?;
    app.set_menu(menu)?;
    Ok(())
}

/// Show a short message in the page (a toast).
#[cfg(desktop)]
fn tell(app: &AppHandle, message: &str) {
    run_in_page(app, &format!("toast:{message}"));
}

/// Check GitHub for a signed update, download and install it, then offer a restart.
#[cfg(desktop)]
fn check_for_updates(app: AppHandle) {
    if UPDATER_PUBKEY.map_or(true, |key| key.trim().is_empty()) {
        run_in_page(&app, "updates");
        return;
    }
    tauri::async_runtime::spawn(async move {
        use tauri_plugin_updater::UpdaterExt;
        tell(&app, "Checking for updates…");
        let updater = match Url::parse(UPDATER_ENDPOINT)
            .map_err(|error| error.to_string())
            .and_then(|url| app.updater_builder().endpoints(vec![url]).map_err(|error| error.to_string()))
            .and_then(|builder| builder.build().map_err(|error| error.to_string()))
        {
            Ok(updater) => updater,
            Err(_) => return run_in_page(&app, "updates"),
        };
        match updater.check().await {
            Ok(Some(update)) => {
                let version = update.version.clone();
                tell(&app, &format!("Downloading Hermione {version}…"));
                match update.download_and_install(|_, _| {}, || {}).await {
                    Ok(()) => run_in_page(&app, &format!("update-ready:{version}")),
                    Err(_) => tell(&app, "The update didn't install. Try again, or download it from GitHub."),
                }
            }
            Ok(None) => tell(&app, &format!("You have the latest version ({}).", app.package_info().version)),
            Err(_) => tell(&app, "Couldn't check for updates. Are you online?"),
        }
    });
}

/// Stop the model server, then start the new version.
#[cfg(desktop)]
fn restart(app: &AppHandle) {
    save_state(app);
    if let Some(models) = app.try_state::<models::Models>() {
        models.stop();
    }
    app.restart();
}

// ------------------------------------------------------------------ menu bar

/// The menu bar item (C3): a click opens "Today", a small window with your
/// work and a quick-add box; right-click has the usual few commands.
#[cfg(desktop)]
fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .item(&MenuItemBuilder::with_id("tray-open", "Open Hermione").build(app)?)
        .item(&MenuItemBuilder::with_id("capture", "Quick capture…").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("tray-quit", "Quit Hermione").build(app)?)
        .build()?;
    let mut tray = TrayIconBuilder::with_id("hermione")
        .tooltip("Hermione")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-open" => show_main(app),
            "tray-quit" => {
                save_state(app);
                app.exit(0);
            }
            other => on_menu(app, other),
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = event {
                let position = rect.position.to_physical::<f64>(1.0);
                let size = rect.size.to_physical::<f64>(1.0);
                toggle_today(tray.app_handle(), position.x + size.width / 2.0, position.y + size.height);
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg(desktop)]
fn show_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    } else {
        let _ = build_main_window(app);
    }
}

#[cfg(desktop)]
const TODAY_WIDTH: f64 = 380.0;

/// Show or hide the Today window under the menu bar icon (`x`, `y` in physical pixels).
#[cfg(desktop)]
fn toggle_today(app: &AppHandle, x: f64, y: f64) {
    if let Some(window) = app.get_webview_window("today") {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
            return;
        }
        place_today(&window, x, y);
        let _ = window.eval("window.dispatchEvent(new Event('hermione:today'))");
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    let handle = app.clone();
    let built = WebviewWindowBuilder::new(app, "today", page("today"))
        .title("Today")
        .inner_size(TODAY_WIDTH, 460.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .user_agent(USER_AGENT)
        .on_navigation(move |url| {
            // An issue picked in Today opens in the main window: /today/open/issues/HER-3.
            if let Some(rest) = url.path().strip_prefix("/today/open/") {
                show_main(&handle);
                run_in_page(&handle, &format!("go:{rest}"));
                if let Some(today) = handle.get_webview_window("today") {
                    let _ = today.hide();
                }
                return false;
            }
            allow_navigation(url)
        })
        .build();
    if let Ok(window) = built {
        place_today(&window, x, y);
        let _ = window.show();
        let _ = window.set_focus();
        let hide = window.clone();
        window.on_window_event(move |event| {
            if matches!(event, WindowEvent::Focused(false)) {
                let _ = hide.hide();
            }
        });
    }
}

#[cfg(desktop)]
fn place_today(window: &tauri::WebviewWindow, x: f64, y: f64) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let left = x - TODAY_WIDTH * scale / 2.0;
    let _ = window.set_position(PhysicalPosition::new(left.max(0.0) as i32, (y + 6.0 * scale) as i32));
}

#[cfg(desktop)]
fn run_in_page(app: &AppHandle, command: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let script = format!(
            "window.hermione && window.hermione.run({})",
            serde_json::to_string(command).unwrap_or_else(|_| "\"\"".into())
        );
        let _ = window.eval(&script);
        let _ = window.set_focus();
    }
}

#[cfg(desktop)]
fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "capture" => open_capture(app),
        "data-folder" => {
            if let Some(dir) = data_dir(app) {
                let _ = open_external(&dir.to_string_lossy());
            }
        }
        "github" => {
            let _ = open_external("https://github.com/ansarbuilds/Hermione");
        }
        "reload" => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.eval("location.reload()");
            }
        }
        "updates" => check_for_updates(app.clone()),
        "back" => run_in_page(app, "back"),
        "forward" => run_in_page(app, "forward"),
        other => run_in_page(app, other),
    }
}

// ------------------------------------------------------------------ data

/// Where the workspace file lives: the app's data folder, unless the person picked another.
pub(crate) fn data_dir(app: &AppHandle) -> Option<PathBuf> {
    // A folder of its own for the smoke test (scripts/smoke.mjs), never the user's data.
    if let Some(dir) = std::env::var_os("HERMIONE_DATA_DIR").filter(|dir| !dir.is_empty()) {
        return Some(PathBuf::from(dir));
    }
    let base = app.path().app_data_dir().ok()?;
    let chosen = std::fs::read_to_string(base.join("location.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<Location>(&text).ok())
        .map(|location| PathBuf::from(location.path))
        .filter(|path| path.is_dir());
    Some(chosen.unwrap_or(base))
}

/// Today's date as days since 1970, enough to reset reminders daily.
fn chrono_day() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() / 86_400)
        .unwrap_or(0)
}

/// Open a URL or folder with the system's default app.
fn open_external(target: &str) {
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").arg(target).status();
    #[cfg(target_os = "windows")]
    let _ = Command::new("cmd").args(["/C", "start", "", target]).status();
    #[cfg(all(unix, not(any(target_os = "macos", target_os = "ios", target_os = "android"))))]
    let _ = Command::new("xdg-open").arg(target).status();
    #[cfg(any(target_os = "ios", target_os = "android"))]
    let _ = target;
}

#[cfg(test)]
mod security_tests {
    //! Q4: the shipped window stays locked down. A change that loosens these
    //! should be a decision, made by editing this test, not an accident.
    fn config() -> serde_json::Value {
        serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json parses")
    }

    #[test]
    fn the_shipped_csp_stays_strict() {
        let csp = config()["app"]["security"]["csp"].as_str().expect("a CSP is set").to_string();
        let directive = |name: &str| csp.split(';').map(str::trim).find(|part| part.starts_with(&format!("{name} "))).unwrap_or("").to_string();
        assert!(!csp.contains("unsafe-eval"), "no eval in the shipped app");
        assert_eq!(directive("default-src"), "default-src 'self'");
        assert_eq!(directive("object-src"), "object-src 'none'");
        assert_eq!(directive("base-uri"), "base-uri 'self'");
        // The page has no network of its own: every request goes through checked Rust commands.
        assert_eq!(directive("connect-src"), "connect-src 'self' ipc: http://ipc.localhost");
        assert!(!csp.contains("http:") || csp.matches("http:").count() == 1, "no plain-http sources beyond the IPC bridge");
        assert!(!csp.contains('*'), "no wildcard sources");
    }

    #[test]
    fn only_the_apps_own_pages_load_in_the_window() {
        let allowed = |raw: &str| super::allow_navigation(&tauri::Url::parse(raw).unwrap());
        assert!(allowed("tauri://localhost/w/hermione"));
        assert!(allowed("http://tauri.localhost/"));
        assert!(allowed("about:blank"));
        for blocked in ["file:///etc/passwd", "data:text/html,<script>1</script>", "javascript:alert(1)", "ftp://example.com/", "x-apple-systempreferences:"] {
            assert!(!allowed(blocked), "{blocked} must not load in the window");
        }
    }

    #[test]
    fn windows_get_only_core_permissions() {
        let capability: serde_json::Value = serde_json::from_str(include_str!("../capabilities/default.json")).expect("capability parses");
        // Core only, and nothing past the defaults except dragging the window by its top strip.
        // Plugins (shell, fs, http) need a review first.
        assert_eq!(capability["permissions"], serde_json::json!(["core:default", "core:window:allow-start-dragging"]), "only reviewed core permissions");
        for permission in capability["permissions"].as_array().expect("a list") {
            assert!(permission.as_str().is_some_and(|name| name.starts_with("core:")), "{permission} is not a core permission");
        }
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
        assert_eq!(std::fs::read_dir(dir).expect("capabilities folder").count(), 1, "one capability file");
    }
}
