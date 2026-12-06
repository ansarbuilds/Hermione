# The sync relay

The relay is how your devices reach each other when they aren't on the same
Wi-Fi. It stores your changes as sealed envelopes and hands them to your other
devices. It can't open them: the key that seals them never leaves your
devices. The design and what the relay can and can't see are in
[decision 004](decisions/004-sync.md) (section 5 and the threat model).

Hermione syncs across Mac, iPad, and iPhone using this relay. You can run your
own for **$0/month** on your Mac with a Cloudflare Named Tunnel, or host it in
Docker on any small VPS — it's one small Rust binary and one SQLite file.

For the visual sync architecture, pairing sequence diagram, and `$0/month`
macOS `launchd` + Cloudflare Named Tunnel walkthrough, see
[docs/guide/sync.md](guide/sync.md).

## Run it with Docker

From the repository:

```bash
docker build -f crates/hermione-relay/Dockerfile -t hermione-relay crates
```

```bash
docker run -d --name hermione-relay -p 8787:8787 -v hermione-relay:/data -e HERMIONE_RELAY_CREATE_TOKEN=pick-a-long-secret hermione-relay
```

`docker stop` shuts it down cleanly: it finishes requests in progress and closes the database.

Or without Docker:

```bash
cargo run --release --manifest-path crates/hermione-relay/Cargo.toml
```

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `HERMIONE_RELAY_ADDR` | `0.0.0.0:8787` | where it listens |
| `HERMIONE_RELAY_DB` | `relay.sqlite3` (`/data/relay.sqlite3` in Docker) | the SQLite file holding everything |
| `HERMIONE_RELAY_CREATE_TOKEN` | not set | if set, creating a vault needs this token, so strangers can't use your relay for their own vaults |
| `HERMIONE_RELAY_QUOTA_MB` | `1024` | how much one vault may store |

Set `HERMIONE_RELAY_CREATE_TOKEN` on any relay reachable from the internet.

## TLS

The relay speaks plain HTTP. Put it behind something that does HTTPS. With
[Caddy](https://caddyserver.com), which gets a certificate by itself, a
`Caddyfile` of:

```
relay.example.com {
	reverse_proxy localhost:8787
}
```

The envelopes are sealed anyway; TLS hides which vault you talk to and your
sign-in token from the network.

## Backups and moving

Everything is in the SQLite file. Back it up while the relay runs with
`sqlite3 relay.sqlite3 ".backup relay-backup.sqlite3"`, or stop the relay and
copy the file. Losing the relay loses nothing your devices still have: they
keep their own copies, and can upload again to a new relay.

## What it checks

- A device signs in by signing a one-time challenge with its device key, and
  gets a token for an hour. A device removed from the vault is shut out at
  once.
- Every envelope's signature must be by a device in the vault, and the
  device uploading it must be the one that signed it.
- Each device's envelopes for a document are numbered 1, 2, 3… with no gaps
  and no number used twice. Sending the same envelope again is fine.
- Uploads are at most 1000 envelopes and 16 MiB; each vault has a quota.

## API

| Request | Does |
| --- | --- |
| `GET /health` | `ok` |
| `POST /v1/vaults` | create a vault: `{vault, device, signature}`, signed over `hermione-relay/v1/create` + vault + device, and optionally the device's `boxKey` and `boxSignature` |
| `POST /v1/vaults/{vault}/challenge` | `{device}` → a challenge, good for a minute and once |
| `POST /v1/vaults/{vault}/session` | `{device, challenge, signature}`, signed over `hermione-relay/v1/session` + vault + device + challenge → `{token}` |
| `POST /v1/vaults/{vault}/docs/{doc}` | upload envelopes (each a 4-byte length, then its bytes) → `{stored, cursor}` |
| `GET /v1/vaults/{vault}/docs/{doc}?after=n&limit=k` | envelopes after cursor `n`, each as an 8-byte cursor and a frame; `x-hermione-more: true` when there are more |
| `GET /v1/vaults/{vault}/changes?after=n` | which documents have something after `n`; `snapshot` is set when a snapshot replaced envelopes after `n`, so fetch it first |
| `PUT /v1/vaults/{vault}/snapshots/{doc}?through=n` | store a sealed snapshot of a document holding everything up to cursor `n`, and drop those envelopes; `409` if the relay has one as recent |
| `GET`/`PUT /v1/vaults/{vault}/blobs/{name}/{part}` | one sealed part of an attachment (up to 4 MiB, numbered from 1), with `x-hermione-parts` on reads; parts never change |
| `GET /v1/vaults/{vault}/blobs` | every attachment stored: name, parts, bytes, when its last part came |
| `DELETE /v1/vaults/{vault}/blobs/{name}` | delete an attachment's parts and free its space; devices do this for attachments nothing has used for 30 days |
| `GET /v1/vaults/{vault}/snapshots/{doc}` | the latest snapshot, with `x-hermione-through`: read envelopes after that next |
| `GET`/`POST /v1/vaults/{vault}/devices` | the device list and the current key `epoch`; add a paired device |
| `DELETE /v1/vaults/{vault}/devices/{device}?epoch=n` | remove a device and start key epoch `n`, which must be the current epoch plus one; otherwise `409` with the current `epoch` |
| `DELETE /v1/vaults/{vault}` | delete the vault and everything stored for it |
| WebSocket `/v1/vaults/{vault}/watch?token=…` | `{"cursor": n}` on connecting and whenever something new arrives |
| `GET`/`PUT /v1/vaults/{vault}/devices/{device}/keys` | a device's sealed vault keys: any paired device may leave them, only that device may take them |
| `PUT /v1/vaults/{vault}/recovery` | the keys sealed for the recovery phrase: `{lookup, access, box}` |
| `POST /v1/recovery/{lookup}/challenge` | a one-time challenge for a phrase's access key |
| `POST /v1/recovery/{lookup}/open` | `{challenge, signature, device, boxKey, boxSignature}`, signed by the access key over `hermione-relay/v1/recovery` + lookup + challenge + device → `{vault, box}`, and the device joins the vault |
| `POST /v1/vaults/{vault}/pairing` | `{mailbox}`: open a pairing mailbox for six minutes |
| `GET`/`PUT /v1/pairing/{mailbox}/hello` and `…/welcome` | the new device's sealed hello (no sign-in needed) and the paired device's sealed welcome (signed in); each written once, `204` until it comes |

Ids are hex. Every request after sign-in sends `Authorization: Bearer <token>`.
Errors are `{"error": "..."}`; a numbering conflict also says which number
comes `next`.
