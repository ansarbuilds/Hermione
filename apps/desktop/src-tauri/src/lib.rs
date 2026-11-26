use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::menu::{AboutMetadata, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{
    AppHandle, LogicalPosition, Manager, PhysicalPosition, PhysicalSize, RunEvent, Url, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

mod models;
mod net_commands;
mod store_commands;

const PORTS: std::ops::Range<u16> = 47321..47340;
const USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Hermione/0.2.0 Tauri";

struct ServerProcess(Mutex<Option<Child>>);
struct ServerPort(Mutex<Option<u16>>);
struct Notified(Mutex<HashSet<String>>);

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

/// The updater's public key, set when the release build is made (see docs/releasing.md).
/// Without it, "Check for Updates…" compares versions with GitHub and links to the download.
const UPDATER_PUBKEY: Option<&str> = option_env!("HERMIONE_UPDATER_PUBKEY");
const UPDATER_ENDPOINT: &str = "https://github.com/ansarbuilds/Hermione/releases/latest/download/latest.json";

pub fn run() {
    let commands = store_commands::builder();
    let mut builder = tauri::Builder::default().invoke_handler(commands.invoke_handler());
    if let Some(key) = UPDATER_PUBKEY.filter(|key| !key.trim().is_empty()) {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(key.trim()).build());
    }
    builder
        .manage(ServerProcess(Mutex::new(None)))
        .manage(ServerPort(Mutex::new(None)))
        .manage(Notified(Mutex::new(HashSet::new())))
        .manage(store_commands::DataStore::default())
        .manage(models::Models::default())
        .plugin(tauri_plugin_notification::init())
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
        .setup(|app| {
            let handle = app.handle().clone();
            build_main_window(&handle)?;
            build_menu(&handle)?;
            let quick = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Space);
            let _ = app.global_shortcut().register(quick);
            // In development the dev server is already running; the new app
            // needs no server at all.
            if cfg!(debug_assertions) || cfg!(feature = "spa") {
                return Ok(());
            }
            thread::spawn(move || open_workspace(handle));
            Ok(())
        })
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .build(tauri::generate_context!())
        .expect("Hermione failed to start")
        .run(|app, event| {
            if matches!(event, RunEvent::ExitRequested { .. }) {
                save_state(app);
            }
            if matches!(event, RunEvent::Exit) {
                if let Some(models) = app.try_state::<models::Models>() {
                    models.stop();
                }
                if let Some(server) = app.try_state::<ServerProcess>() {
                    if let Some(child) = server.0.lock().ok().and_then(|mut slot| slot.take()) {
                        let _ = kill_child(child);
                    }
                }
            }
        });
}

// ------------------------------------------------------------------ windows

fn state_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("window.json"))
}

fn saved_state(app: &AppHandle) -> Option<WindowState> {
    let text = std::fs::read_to_string(state_file(app)?).ok()?;
    serde_json::from_str(&text).ok()
}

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
        _ => true,
    }
}

fn build_main_window(app: &AppHandle) -> tauri::Result<()> {
    // In development the web app runs on its own dev server; in a build the
    // splash page shows until the bundled server is ready. The new app (the
    // `spa` feature) is bundled itself, so it opens straight away; any path
    // without a file falls back to its index.html, and its router opens /app.
    let start = if cfg!(feature = "spa") {
        if cfg!(debug_assertions) {
            WebviewUrl::External("http://localhost:5173/app".parse().expect("valid dev URL"))
        } else {
            WebviewUrl::App("app".into())
        }
    } else if cfg!(debug_assertions) {
        WebviewUrl::External("http://localhost:3000/app".parse().expect("valid dev URL"))
    } else {
        WebviewUrl::App("index.html".into())
    };
    let mut builder = WebviewWindowBuilder::new(app, "main", start)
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
            .traffic_light_position(LogicalPosition::new(16.0, 22.0));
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

/// A small window for jotting down an issue from anywhere (Shift-Cmd-Space).
fn open_capture(app: &AppHandle) {
    if let Some(existing) = app.get_webview_window("capture") {
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }
    let Some(port) = app.state::<ServerPort>().0.lock().ok().and_then(|slot| *slot) else { return };
    let Ok(url) = format!("http://127.0.0.1:{port}/capture").parse::<Url>() else { return };
    let handle = app.clone();
    let built = WebviewWindowBuilder::new(app, "capture", WebviewUrl::External(url))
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
fn tell(app: &AppHandle, message: &str) {
    run_in_page(app, &format!("toast:{message}"));
}

/// Check GitHub for a signed update, download and install it, then offer a restart.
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

/// Stop the server cleanly, then start the new version.
fn restart(app: &AppHandle) {
    save_state(app);
    if let Some(server) = app.try_state::<ServerProcess>() {
        if let Some(child) = server.0.lock().ok().and_then(|mut slot| slot.take()) {
            let _ = kill_child(child);
        }
    }
    app.restart();
}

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

// ------------------------------------------------------------------ server

/// Where the workspace file lives: the app's data folder, unless the person picked another.
pub(crate) fn data_dir(app: &AppHandle) -> Option<PathBuf> {
    let base = app.path().app_data_dir().ok()?;
    let chosen = std::fs::read_to_string(base.join("location.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<Location>(&text).ok())
        .map(|location| PathBuf::from(location.path))
        .filter(|path| path.is_dir());
    Some(chosen.unwrap_or(base))
}

fn open_workspace(app: AppHandle) {
    let resource_dir = match app.path().resource_dir() {
        Ok(dir) => dir,
        Err(error) => return show_error(&app, &format!("Could not find the app resources. {error}")),
    };
    let Some(server_js) = find_server(&resource_dir) else {
        return show_error(&app, "The workspace server is not inside this app.");
    };
    let Some(port) = PORTS.into_iter().find(|port| port_is_free(*port)) else {
        return show_error(&app, "Every local port Hermione tried was already in use.");
    };

    let node = node_binary(&resource_dir);
    let config_dir = app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from(".").join("hermione-data"));
    let data = data_dir(&app).unwrap_or_else(|| config_dir.clone());
    let _ = std::fs::create_dir_all(&data);

    let mut command = Command::new(&node);
    command
        .arg(&server_js)
        .current_dir(server_js.parent().unwrap_or(Path::new(".")))
        .env("PORT", port.to_string())
        .env("HOSTNAME", "127.0.0.1")
        .env("NODE_ENV", "production")
        .env("HERMIONE_HOME", &data)
        .env("HERMIONE_CONFIG_DIR", &config_dir)
        .env("HERMIONE_VERSION", app.package_info().version.to_string())
        .env("HERMIONE_RESOURCES", &resource_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    // Its own process group, so quitting also stops anything the server
    // started (the llama-server behind Hermione AI).
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            return show_error(&app, &format!("Could not start the workspace (looked for {}). {error}", node.display()))
        }
    };

    if !wait_until_ready(port, &mut child) {
        let mut detail = String::new();
        if let Some(stderr) = child.stderr.as_mut() {
            let _ = stderr.read_to_string(&mut detail);
        }
        let _ = child.kill();
        let extra = if detail.trim().is_empty() { String::new() } else { format!(" {detail}") };
        return show_error(&app, &format!("The workspace did not start.{extra}"));
    }

    if let Ok(mut slot) = app.state::<ServerProcess>().0.lock() {
        *slot = Some(child);
    }
    if let Ok(mut slot) = app.state::<ServerPort>().0.lock() {
        *slot = Some(port);
    }

    let url: Url = format!("http://127.0.0.1:{port}/app").parse().unwrap();
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.navigate(url);
    }

    // Remind about work due today, once per issue per day, checking hourly.
    let handle = app.clone();
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(20));
        notify_due(&handle, port);
        thread::sleep(Duration::from_secs(60 * 60));
    });
}

#[derive(Deserialize)]
struct Due {
    id: String,
    key: String,
    summary: String,
    overdue: bool,
}

fn notify_due(app: &AppHandle, port: u16) {
    let Some(body) = http_get(port, "/api/due") else { return };
    let Ok(items) = serde_json::from_str::<Vec<Due>>(&body) else { return };
    let today = chrono_day();
    let notified = app.state::<Notified>();
    let Ok(mut seen) = notified.0.lock() else { return };
    for item in items {
        let mark = format!("{today}:{}", item.id);
        if !seen.insert(mark) {
            continue;
        }
        let title = if item.overdue { format!("{} is overdue", item.key) } else { format!("{} is due today", item.key) };
        let _ = app.notification().builder().title(title).body(item.summary).show();
    }
}

/// Today's date as days since 1970, enough to reset reminders daily.
fn chrono_day() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() / 86_400)
        .unwrap_or(0)
}

fn http_get(port: u16, path: &str) -> Option<String> {
    let mut stream = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_secs(2)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(10))).ok()?;
    write!(stream, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n").ok()?;
    let mut response = String::new();
    stream.read_to_string(&mut response).ok()?;
    let (head, body) = response.split_once("\r\n\r\n")?;
    if !head.starts_with("HTTP/1.1 200") {
        return None;
    }
    // Next may answer with chunked encoding; join the chunks.
    if head.to_ascii_lowercase().contains("transfer-encoding: chunked") {
        let mut out = String::new();
        let mut rest = body;
        while let Some((size, after)) = rest.split_once("\r\n") {
            let n = usize::from_str_radix(size.trim(), 16).ok()?;
            if n == 0 {
                break;
            }
            out.push_str(after.get(..n)?);
            rest = after.get(n + 2..)?;
        }
        return Some(out);
    }
    Some(body.to_string())
}

/// Open a URL or folder with the system's default app.
fn open_external(target: &str) {
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").arg(target).status();
    #[cfg(target_os = "windows")]
    let _ = Command::new("cmd").args(["/C", "start", "", target]).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = Command::new("xdg-open").arg(target).status();
}

fn find_server(resource_dir: &Path) -> Option<PathBuf> {
    let root = resource_dir.join("server");
    [root.join("apps/web/server.js"), root.join("server.js")]
        .into_iter()
        .find(|path| path.exists())
}

fn node_binary(resource_dir: &Path) -> PathBuf {
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    let bundled = resource_dir.join(name);
    if bundled.exists() { bundled } else { PathBuf::from(name) }
}

fn port_is_free(port: u16) -> bool {
    std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn wait_until_ready(port: u16, child: &mut Child) -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    for _ in 0..80 {
        if child.try_wait().ok().flatten().is_some() {
            return false;
        }
        if let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(200)) {
            let _ = stream.write_all(b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
            let mut buf = [0; 16];
            if stream.read(&mut buf).ok().unwrap_or(0) > 0 {
                return true;
            }
        }
        thread::sleep(Duration::from_millis(250));
    }
    false
}

fn show_error(app: &AppHandle, message: &str) {
    let script = format!(
        "const node = document.getElementById('status'); if (node) node.textContent = {};",
        serde_json::to_string(message).unwrap_or_else(|_| "\"Hermione could not start.\"".into())
    );
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval(&script);
    }
}

fn kill_child(mut child: Child) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        // Negative pid: the whole group (Node and its children).
        let _ = Command::new("kill").args(["-TERM", "--", &format!("-{}", child.id())]).status();
    }
    child.kill()
}
