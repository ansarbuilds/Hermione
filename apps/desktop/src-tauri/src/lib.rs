use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent};

const PORTS: std::ops::Range<u16> = 47321..47340;

struct ServerProcess(Mutex<Option<Child>>);

pub fn run() {
    tauri::Builder::default()
        .manage(ServerProcess(Mutex::new(None)))
        .setup(|app| {
            if cfg!(debug_assertions) {
                return Ok(());
            }
            let handle = app.handle().clone();
            thread::spawn(move || open_workspace(handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Hermione failed to start")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit) {
                if let Some(server) = app.try_state::<ServerProcess>() {
                    if let Some(child) = server.0.lock().ok().and_then(|mut slot| slot.take()) {
                        let _ = kill_child(child);
                    }
                }
            }
        });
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
    let data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from(".").join("hermione-data"));
    let _ = std::fs::create_dir_all(&data_dir);

    let mut command = Command::new(&node);
    command
        .arg(&server_js)
        .current_dir(server_js.parent().unwrap_or(Path::new(".")))
        .env("PORT", port.to_string())
        .env("HOSTNAME", "127.0.0.1")
        .env("NODE_ENV", "production")
        .env("HERMIONE_HOME", &data_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            return show_error(
                &app,
                &format!("Could not start the workspace (looked for {}). {error}", node.display()),
            )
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

    if let Some(server) = app.try_state::<ServerProcess>() {
        if let Ok(mut slot) = server.0.lock() {
            *slot = Some(child);
        }
    }

    let url: tauri::Url = format!("http://127.0.0.1:{port}").parse().unwrap();
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.navigate(url);
    }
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
        let _ = Command::new("kill").arg(child.id().to_string()).status();
    }
    child.kill()
}
