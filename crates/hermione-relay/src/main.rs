//! `hermione-relay`: run the relay. Settings come from the environment:
//!
//! - `HERMIONE_RELAY_ADDR`: where to listen (default `0.0.0.0:8787`). Put TLS
//!   in front (Caddy, a load balancer); the relay speaks plain HTTP.
//! - `HERMIONE_RELAY_DB`: the SQLite file (default `relay.sqlite3`).
//! - `HERMIONE_RELAY_CREATE_TOKEN`: if set, creating a vault needs it.
//! - `HERMIONE_RELAY_QUOTA_MB`: storage per vault (default 1024).

use hermione_relay::{router, Config, Relay};

#[tokio::main]
async fn main() {
    let addr = std::env::var("HERMIONE_RELAY_ADDR").unwrap_or_else(|_| "0.0.0.0:8787".into());
    let db = std::env::var("HERMIONE_RELAY_DB").unwrap_or_else(|_| "relay.sqlite3".into());
    let mut config = Config {
        create_token: std::env::var("HERMIONE_RELAY_CREATE_TOKEN")
            .ok()
            .filter(|token| !token.is_empty()),
        ..Config::default()
    };
    if let Some(megabytes) = std::env::var("HERMIONE_RELAY_QUOTA_MB")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
    {
        config.quota_bytes = megabytes << 20;
    }
    let relay = Relay::open(Some(std::path::Path::new(&db)), config).unwrap_or_else(|error| {
        eprintln!("relay: can't open {db}: {error}");
        std::process::exit(1);
    });
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .unwrap_or_else(|error| {
            eprintln!("relay: can't listen on {addr}: {error}");
            std::process::exit(1);
        });
    eprintln!("relay: listening on {addr}, storing in {db}");
    axum::serve(listener, router(relay))
        .with_graceful_shutdown(stopped())
        .await
        .unwrap_or_else(|error| eprintln!("relay: {error}"));
}

/// Ctrl-C, or the SIGTERM that Docker and systemd send to stop a service.
async fn stopped() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut term = signal(SignalKind::terminate()).expect("can listen for SIGTERM");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = term.recv() => {}
        }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
    eprintln!("relay: stopping");
}
