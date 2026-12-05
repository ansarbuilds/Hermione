//! The bridge for AI apps on this Mac (docs/guide/ai-apps.md): Claude Code,
//! Delta, Antigravity and other MCP clients run `mcp/hermione-mcp.mjs`, which
//! talks to the running app over a socket in the data folder. A request is
//! one JSON line; the page takes it with `bridge_next`, carries it out with the
//! same library and assistant the window uses (apps/app/src/bridge.ts), and
//! answers with `bridge_reply`. So a change shows in the window at once, is in
//! Undo, and nothing else ever writes the data folder (hermione-store keeps
//! one writer at a time).
//!
//! The socket is only readable by you (0600 in a folder that is yours), the
//! same as the data files next to it.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Condvar, Mutex};
use std::time::Duration;

use serde::Serialize;
use specta::Type;
use tauri::{AppHandle, Manager, State};

/// A request waiting for the page.
#[derive(Clone, Serialize, Type)]
pub struct BridgeRequest {
    pub id: u32,
    /// The request line as sent, JSON.
    pub body: String,
}

#[derive(Default)]
pub struct Bridge {
    queue: Mutex<VecDeque<BridgeRequest>>,
    ready: Condvar,
    waiting: Mutex<HashMap<u32, Sender<String>>>,
    next: AtomicU64,
}

/// The longest a client waits: a cold Hermione AI model can take a while.
const ANSWER_WITHIN: Duration = Duration::from_secs(120);
/// The longest one request line can be.
const LINE_LIMIT: usize = 1 << 20;

impl Bridge {
    fn ask(&self, body: String) -> Option<String> {
        let id = (self.next.fetch_add(1, Ordering::Relaxed) % u64::from(u32::MAX)) as u32;
        let (send, receive) = channel();
        self.waiting.lock().ok()?.insert(id, send);
        self.queue
            .lock()
            .ok()?
            .push_back(BridgeRequest { id, body });
        self.ready.notify_all();
        let answer = receive.recv_timeout(ANSWER_WITHIN).ok();
        if let Ok(mut waiting) = self.waiting.lock() {
            waiting.remove(&id);
        }
        if answer.is_none() {
            if let Ok(mut queue) = self.queue.lock() {
                queue.retain(|item| item.id != id);
            }
        }
        answer
    }
}

/// The page asks for the next request; waits up to 20 seconds, then returns none so it asks again.
#[tauri::command]
#[specta::specta]
pub async fn bridge_next(app: AppHandle) -> Option<BridgeRequest> {
    tauri::async_runtime::spawn_blocking(move || {
        let bridge = app.state::<Bridge>();
        let queue = bridge.queue.lock().ok()?;
        let (mut queue, _) = bridge
            .ready
            .wait_timeout_while(queue, Duration::from_secs(20), |queue| queue.is_empty())
            .ok()?;
        queue.pop_front()
    })
    .await
    .ok()
    .flatten()
}

/// The page's answer to a request, JSON.
#[tauri::command]
#[specta::specta]
pub fn bridge_reply(state: State<Bridge>, id: u32, body: String) {
    if let Some(send) = state
        .waiting
        .lock()
        .ok()
        .and_then(|mut waiting| waiting.remove(&id))
    {
        let _ = send.send(body);
    }
}

#[cfg(all(unix, not(any(target_os = "android", target_os = "ios"))))]
pub fn start(app: &AppHandle) {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::UnixListener;

    // Always in the app's own folder, even when the data was moved elsewhere,
    // so mcp/hermione-mcp.mjs finds it without reading settings.
    let dir = std::env::var_os("HERMIONE_DATA_DIR")
        .filter(|dir| !dir.is_empty())
        .map(std::path::PathBuf::from);
    let Some(dir) = dir.or_else(|| app.path().app_data_dir().ok()) else {
        return;
    };
    // HERMIONE_BRIDGE_SOCKET is for tests: socket paths can't be longer than about 100 bytes.
    let path = std::env::var_os("HERMIONE_BRIDGE_SOCKET")
        .filter(|path| !path.is_empty())
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| dir.join("bridge.sock"));
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    // A socket left by a crash would stop the bind; nothing else uses this name.
    let _ = std::fs::remove_file(&path);
    let listener = match UnixListener::bind(&path) {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("The AI apps bridge is off: {error}");
            return;
        }
    };
    let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    let app = app.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let app = app.clone();
            std::thread::spawn(move || {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
                let Ok(mut writer) = stream.try_clone() else {
                    return;
                };
                let mut reader = BufReader::new(stream.take(LINE_LIMIT as u64));
                let mut line = String::new();
                loop {
                    line.clear();
                    match reader.read_line(&mut line) {
                        Ok(0) | Err(_) => return,
                        Ok(_) => {}
                    }
                    let body = line.trim();
                    if body.is_empty() {
                        continue;
                    }
                    let answer = if serde_json::from_str::<serde_json::Value>(body).is_err() {
                        r#"{"error":"That wasn't JSON."}"#.to_string()
                    } else {
                        app.state::<Bridge>()
                            .ask(body.to_string())
                            .unwrap_or_else(|| {
                                r#"{"error":"Hermione didn't answer in time. Is its window open?"}"#
                                    .to_string()
                            })
                    };
                    if writer
                        .write_all(answer.as_bytes())
                        .and_then(|()| writer.write_all(b"\n"))
                        .is_err()
                    {
                        return;
                    }
                }
            });
        }
    });
}

#[cfg(not(all(unix, not(any(target_os = "android", target_os = "ios")))))]
pub fn start(_app: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn a_request_reaches_the_page_and_its_answer_comes_back() {
        let bridge = Arc::new(Bridge::default());
        let asking = bridge.clone();
        let client = std::thread::spawn(move || asking.ask(r#"{"op":"projects"}"#.into()));
        let request = loop {
            if let Some(found) = bridge.queue.lock().unwrap().pop_front() {
                break found;
            }
            std::thread::sleep(Duration::from_millis(5));
        };
        assert_eq!(request.body, r#"{"op":"projects"}"#);
        loop {
            if let Some(send) = bridge.waiting.lock().unwrap().remove(&request.id) {
                send.send("{\"ok\":true}".into()).unwrap();
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(client.join().unwrap().as_deref(), Some("{\"ok\":true}"));
        assert!(bridge.waiting.lock().unwrap().is_empty());
    }
}
