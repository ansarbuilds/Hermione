# 004 — Sync between devices, and what it protects against

Status: proposed, November 2026 (E1 in [plan.md](../plan.md)). Builds on
[003](003-core.md). Background and sources:
[research](../research/2026-11-roadmap-research.md), and in plain words,
[next-steps.md](../next-steps.md) step 3.

## What we want

1. Your Mac, iPad and iPhone (later Windows and Android) each keep a full copy
   and work offline. Changes made apart merge when the devices meet again,
   and nothing you wrote is silently lost.
2. Whoever runs the relay, including us, can't read your data or forge a
   change. They can only store and pass on sealed envelopes.
3. Pairing a device and recovering from a lost one are simple enough for
   someone who has never heard of encryption, and honest about the one hard
   rule: lose every device *and* the recovery phrase, and the data is gone.
4. The relay is a small, self-hostable Rust service. Hosting it is what Pro
   pays for; running your own is free.

**Not in this version:** sharing a project with *other people*. That needs
group keys and per-person permissions on encrypted data, which is what
Automerge's Keyhive is building (still alpha in November 2026). v1 syncs one
person's devices. The format below leaves room to adopt Keyhive later
without changing what people see (a vault key, devices, a phrase).

## Words used here

- **Vault:** everything one person syncs: all projects, pages, the profile.
  One vault per person, with one random 256-bit **vault key**.
- **Device:** one install of Hermione. It has its own keys and a name
  ("MacBook Air").
- **Document:** a unit that merges on its own (an Automerge document).
- **Envelope:** one encrypted, signed batch of changes to one document.
- **Relay:** the server that stores envelopes in order and tells devices when
  there are new ones.

## Decision

### 1. Automerge documents, owned by Rust

We keep decision 3 of the plan: **Automerge** (the Rust crate, 0.12 today;
the "3.x" in the research is the JavaScript package's numbering), with Loro
(1.19) as the fallback if Automerge falls short in E2. Automerge runs in the
Rust side of the app, next to the store, on every platform.

Documents, all with random UUIDs as ids (never slugs or names, which the
relay would see):

| Document | Holds |
| --- | --- |
| Vault | project list and order, removed projects, profile, the device list |
| Project (one each) | the v3 workspace record: issues, statuses, sprints, releases, labels, fields, views, people |
| Page body (one each) | a page's text, so long wikis don't make the project document grow without bound |

How the v3 record maps onto Automerge:

- Every **map keyed by id** (issues, statuses, sprints…) is an Automerge map.
  Two devices adding issues add different keys, so nothing clashes.
- Every **short field** (summary, status, assignee, priority, rank, dates) is
  a plain value: if two devices set the same field, one value wins the same
  way on every device (Automerge's rule), and the other stays in history.
- **Ranks** are already fractional strings (B4), so moving a card changes one
  field. Two cards dropped into the same gap at once can get equal ranks;
  ties sort by id, so every device shows the same order.
- **Long text** (issue descriptions, page bodies) is Automerge text, so two
  people typing in different paragraphs both keep their words.
- **Lists inside an issue** become: comments, links, worklogs, attachments
  and activity maps keyed by id (links by type and issue), read back oldest
  first; labels and watchers sets, stored as name → the position it was first
  added at, so their order holds. Any other list is replaced whole, and only
  when it changed. Page versions are keyed by when and by whom.
- **Not synced:** undo history (it's per device), daily backups, assistant and
  model settings (a model path is per machine), the data-folder location, the
  window position, and the licence key (the relay checks the subscription
  itself).

### 2. How a change travels

1. The TypeScript core applies the change as today and produces the values
   before and after, field by field (B3, `diffValues`).
2. The app hands those values to Rust, which writes them into the document as
   one Automerge change, labelled with the change type ("issue.move") and the
   device. Text fields are sent as the smallest edit between before and after,
   so concurrent typing merges by character.
3. Rust keeps `workspace.json` as a **projection**: the merged documents
   turned back into the v3 file the app already reads. The `Store`, the
   library and every screen stay as they are. The documents are the truth;
   `workspace.json` and its backups are a cache that can always be rebuilt.
4. Rust seals the change into an envelope (below) and queues it for the relay
   and for nearby devices. Offline, envelopes wait; the status icon says how
   many.
5. Incoming envelopes are checked, opened, merged, and the projection is
   rewritten; the page re-reads it (`live.refresh`), the way it already does
   after a save.

**Rules a merge can break, and the fix.** Each change is valid on its own
device, but two can combine into something no single device would make. After
every merge, one deterministic **repair** step runs when a workspace is read
(`packages/core/src/repair.ts`), the same on every device, so devices still
agree. It depends only on the data. Its fixes reach the documents the next
time that workspace is saved, and since every device computes the same fix,
those writes agree rather than fight:

| Clash | Repair |
| --- | --- |
| Two devices create HER-12 at once | the later one by creation time, then id, gets the next free number and key; links use ids, so nothing breaks |
| An issue's parent, sprint, release or status was deleted elsewhere | parent cleared, sprint and release cleared, status set to the workflow's first status (a deleted status's category is gone with it) |
| A link to an issue deleted elsewhere | the link is dropped |
| Page A moved under B on one device, B under A on another | the loop is cut at the lowest id, which becomes a top-level page; the same for issue parents |
| A page's parent deleted elsewhere | the page moves to the top level |
| The same label or watcher added twice | kept once |
| An issue edited on one device and deleted on another | delete wins; the edit is in the document's history, and Trash (C24) will bring it back |
| A page deleted while its body was edited | delete wins for the page; its body document is kept until compaction, so Trash can restore it |
| Same label renamed to two names | one rename wins (Automerge rule); issues keep the label name they point at, and a name with no label entry still shows, in its default colour |

**Undo with sync.** Today an undo step stores whole issues and pages as they
were, which would overwrite someone else's later edit. With sync, undo uses
the same before-and-after values: it puts back only the fields that change
touched, and only if they still hold what that change wrote. Otherwise it says
"changed since on another device" and skips that field.

### 3. Envelopes and encryption

Each envelope carries:

| Part | Visible to the relay | Content |
| --- | --- | --- |
| version, vault id, document id, device id, device sequence number | yes | random ids and a counter |
| key epoch | yes | which vault key sealed it (changes after a revoke) |
| nonce | yes | 24 random bytes |
| ciphertext | sealed | the Automerge change bytes, padded |
| signature | yes | Ed25519, by the device, over everything above |

- **Sealing:** XChaCha20-Poly1305 (RustCrypto `chacha20poly1305`) with a
  per-document key derived from the vault key (HKDF-SHA256 with the document
  id). The visible header is the associated data, so the relay can't move a
  ciphertext to another document, device or position. Random 24-byte nonces
  stay safe even if a device is restored from a backup and reuses a counter.
- **Signing:** each device has an Ed25519 key (`ed25519-dalek`; `ring`, which
  the app already uses, verifies). Devices accept an envelope only if its
  device is in the vault's device list and the signature checks. The relay
  checks signatures too, so it can refuse junk, but trusts nothing else.
- **Padding:** ciphertext is padded up to the next of a few fixed sizes, so
  the relay can't tell a status change from a renamed issue by length.
- **Sequence numbers** are per device and must have no gaps. A gap means the
  relay (or the network) held something back, and the app says so.
- **A device's id is its public key**, and also its Automerge actor, so
  every change names the device that made it. A device opening an envelope
  checks that each change inside is the signer's own: a paired device can't
  pass off changes as another's.
- **Built (E3):** `crates/hermione-sync/src/envelope.rs` (the format, sealing,
  signing, padding to 256 B, 1, 4, 16 or 64 KiB and then 64 KiB steps, and
  sequence tracking) and `exchange.rs` (an outbox that seals only this
  device's changes since its last send, and a receiver that refuses a bad
  envelope on its own without stopping the rest). Changes are sealed
  uncompressed. The first device's import travels as a snapshot, not as
  envelopes, so sequence numbers start after it.
- **Attachments** are not in the documents. Each file is sealed with a key
  derived from the vault key and stored under the keyed hash
  (HMAC-SHA256) of its contents, so the relay can't recognise a known file by
  its hash. Devices fetch them when opened (E10). Built in `blobs.rs`: a file
  is cut into 4 MiB parts, each an envelope called `blob/<name>/<parts>`; the
  attachment record carries the `blob` name. The device that added a file
  uploads it in its next sync, before the record naming it goes out, so a
  name always points at a stored file.
- **Removed attachments** are cleared by the devices, since the relay can't
  see which are in use: once a day a device lists the vault's attachments
  and deletes those no record refers to (anywhere in the documents, archived
  issues included) that have sat unused for 30 days. The wait lets a device that's
  been away bring in an edit that still uses one, and is longer than the 14
  daily backups a restore could bring one back from.

### 4. Keys, pairing and recovery

Each device holds, in the system keychain (Keychain on Apple devices,
Credential Manager on Windows, Keystore on Android): its Ed25519 signing key,
an X25519 key for receiving the vault key, and the vault keys of every epoch.

- **First device:** creates the vault key, shows a **12-word recovery
  phrase** (BIP-39, 128 bits) and won't continue until the person has typed
  three of the words back. The phrase derives a recovery key (HKDF) that seals
  a copy of the vault key, kept on the relay. The phrase itself never leaves
  the device.
- **Pairing (QR):** the paired device shows a QR code with the relay address,
  the vault id and a one-time pairing secret valid for five minutes. The new
  device scans it, sends its public keys sealed with that secret, and the
  paired device shows the new device's name and a short code that both
  screens display. When the person confirms, the paired device seals the
  vault key for the new device and adds it to the device list. Seeing the
  screen is the proof, so the QR code is only shown on request and expires.
- **Recovery:** on a new device, typing the phrase opens the relay's sealed
  copy of the vault key; the device then adds itself like a paired one.
- **Revoking a device (lost laptop):** another device removes it from the
  device list, the relay stops accepting it, and the vault moves to a **new
  key epoch**: a fresh vault key, sealed for each remaining device and for the
  phrase. New envelopes use it. The revoked device can still read what it
  already had (nothing can take that back) but nothing written after.
- **Lost everything:** no devices and no phrase means no data. The app says
  this at setup, plainly, like Obsidian and Anytype do.

**Built (E5):** `crates/hermione-sync/src/keys.rs` and `pairing.rs`, the
relay's side in `crates/hermione-relay/src/keys.rs`, and the Keychain in
`apps/desktop/src-tauri/src/keychain.rs`. Details settled while building:

- Each device signs its X25519 box key with its Ed25519 key, and a key box is
  sealed only for a signed box key, so nobody can slip in their own key under
  a device's name. Key boxes use a fresh X25519 key each time and
  XChaCha20-Poly1305; each holds every epoch's key.
- The phrase derives three things (HKDF): an X25519 key its copy is sealed
  for, a lookup the relay files the copy under, and an Ed25519 access key.
  Devices keep only the public halves (the phrase's "lock", in the vault
  document), so after a revoke any device can reseal the keys for the phrase
  without ever holding the phrase. To
  recover, a new device signs a one-time challenge with the access key, which
  also names the new device, and the relay adds it. The phrase and its sealing
  key never leave the device.
- The relay's pairing mailbox is addressed by an id derived from the invite's
  secret, so the relay never sees the secret. A paired device opens it; the
  new device leaves its hello without an account; only a device of that vault
  can leave the welcome; each is written once, and the mailbox closes after
  six minutes.
- The welcome is signed by the device that sends it, and the new device checks
  that device is in the vault's list once it signs in.
- The six-digit code comes from the invite's secret and the new device's keys,
  so a second device answering the same QR code shows a different code.
- On a Mac the keys are in the login keychain, which stays on that Mac.

**Built (E6):** the device list devices trust is in the vault document
(`crates/hermione-sync/src/devices.rs`): each device's name, signed box key,
when it joined and, once removed, the key epoch that began then. Every entry
is a signed, sealed change from a device already in the vault, so the relay
can't add or hide one; the relay's own list only decides who may upload.

- Removing a device (`exchange::Rotation`) makes the next epoch's key and
  seals every epoch's key for each device that stays and for the phrase. It
  is applied only after the relay accepts `DELETE …/devices/{device}?epoch=n`,
  and the relay accepts only the current epoch plus one, so two devices
  removing at the same moment can't make two keys for one epoch; the second
  is told to fetch the new key and try again.
- Envelopes from a removed device still open if sealed before its revoke's
  epoch, and never after. Adding a removed device back doesn't undo it.
- **Accepted limit:** a removed device still holds the older keys, so it
  could make new envelopes under an old epoch. The relay refuses its
  uploads; Wi-Fi sync (E7) must check the same list before taking anything
  from a nearby device. The person sees when it was removed and, from then
  on, its changes no longer arrive.

### 5. The relay

A small Rust HTTP service (axum) with SQLite for logs and the filesystem (or
an object store) for blobs. One binary and a Docker image (E4).

| Request | Does |
| --- | --- |
| `POST /v1/vaults` | create a vault (first device's public keys; a Pro check on the hosted relay) |
| `POST /v1/session` | a device signs a challenge and gets a short-lived token |
| `POST /v1/vaults/{vault}/docs/{doc}` | append envelopes; the relay gives each a server sequence number |
| `GET /v1/vaults/{vault}/docs/{doc}?after=n` | envelopes after `n`, or a snapshot then the rest |
| `GET /v1/vaults/{vault}/changes?after=cursor` | which documents changed (so a phone doesn't ask about every project) |
| `PUT`/`GET /v1/vaults/{vault}/snapshots/{doc}?through=n` | a sealed whole copy of the document holding every envelope up to cursor `n`; the relay drops those envelopes (E11) |
| `PUT`/`GET /v1/vaults/{vault}/blobs/{name}/{part}` | sealed attachments, in parts of up to 4 MiB (E10) |
| `GET /v1/vaults/{vault}/blobs`, `DELETE …/blobs/{name}` | list attachments, delete an unused one |
| `GET`/`DELETE /v1/vaults/{vault}/devices/...` | public keys, the sealed vault keys, revoking |
| WebSocket `/v1/vaults/{vault}/watch` | "something new" pings while the app is open |

The relay can't compute what a device is missing over ciphertext, so it
doesn't try: devices pull everything after the last sequence number they saw,
open it and merge (Automerge ignores changes it already has). Snapshots let
the relay drop old entries once every device has moved past them; a device
that comes back after a long time gets the snapshot instead.

**Built (E4):** `crates/hermione-relay`, documented in
[`docs/relay.md`](../relay.md). Besides the signature, it checks that the
uploading device signed each envelope and that each device's numbers for a
document have no gaps or reuse. Snapshots, attachments and the sealed vault
keys come with E11, E10 and E5. After a revoke the relay still serves the
revoked device's earlier envelopes, so devices must keep accepting a revoked
device's envelopes sealed before its revoke (E6).

**Nearby devices (E7):** paired devices also exchange the same envelopes
directly over Wi-Fi. Built with plain TCP and a UDP broadcast beacon rather
than Iroh, so no new libraries: the beacon carries a tag derived from the vault
key (only the vault's devices recognise it), each side signs the other's fresh
nonce with its device key and must be on the trusted list, then each sends the
envelopes the other lacks from an envelope log, so changes hop through a third
device. The connection isn't encrypted because what crosses it already is:
someone on the network sees device and document ids and sizes, never content.
A device uploads only its own envelopes to the relay, never ones it got
over Wi-Fi, and remembers the last of its own the relay took per document, so
what it sealed for a nearby device while offline goes up once it's back.
When a snapshot holds a document (one this device left or one it opened), the
log lets go of that document's envelopes, keeping only this device's own the
relay hasn't taken yet; a floor per sender and document stops a nearby device
from handing them back. A device further behind than a snapshot catches up
from the relay.
Iroh (encrypted transport, hole punching) stays an option later. It's a
second way to deliver envelopes, not a second format, and it works without
internet. iCloud (CloudKit) could be a third, Apple-only route later; live
iCloud Drive syncing of `workspace.json` stays ruled out (it overwrites whole
files and makes conflicted copies).

### 6. Moving an existing workspace into sync (E13)

The first device turns its `workspace.json` into documents **once**, and the
vault records that it did. Other devices join by pulling, never by importing:
importing the same sample on two devices would create two copies of every
issue that can't be merged back into one. A joining device that already has
its own projects is asked to either replace them with the synced ones or add
them as separate projects; either way its old data is kept as a backup first.

### 7. Changing the format later

Envelopes and documents carry a version. Changes to the format are additive
(new fields, new document types); a device that meets a newer version than it
understands keeps working offline and asks to be updated before it syncs.

## Threat model

What we protect: the content of every project, page, comment and attachment,
and the integrity of changes (nobody can make a change look like yours).

| Who | Can | Can't | Notes |
| --- | --- | --- | --- |
| The relay operator, us included, or someone who breaks into it | see vault, document and device ids, sizes (rounded), times, IP addresses; delay, drop or withhold envelopes; delete the vault | read anything; forge, alter or replay a change undetected; move a change between documents | withholding shows as a gap or as "last heard from MacBook 2 days ago"; local copies and backups survive a deleted vault |
| Someone on the network (café Wi-Fi) | see that a device talks to the relay | read or change traffic | TLS to the relay; envelopes are sealed anyway; nearby sync sends only sealed envelopes, after both devices prove their keys |
| A thief with a locked device | little, if the disk is encrypted (FileVault, iOS data protection) | get keys out of the keychain without the device password | revoke the device from another one |
| A thief with an unlocked device, or malware running as you | everything the app can see | anything after the device is revoked | out of reach of any app; the honest answer is revoke and rotate |
| A revoked device | keep what it already synced | read or write anything after the new key epoch | |
| Another customer of the same relay | nothing of yours | read or list your vault | vault access needs a device key in your device list |
| Someone holding your recovery phrase | everything, like a new device | | the phrase is a master key: the app says to store it like a password |
| A legal demand to the relay operator | the same as the operator | the content | we can only hand over sealed envelopes and metadata |

**What stays visible (metadata).** How many projects and pages you have, how
often and when you work, from which IP addresses, and roughly how big your
changes are. Padding blunts sizes; hiding the rest would need cover traffic or
mixing, which is out of scope. The privacy screen (A13) will say this.

**Things we accept.** A relay can hold back the newest changes (it can't fake
them); the app shows when each device was last heard from. A compromised
device that is still paired can write bad changes, which history and undo can
reverse once it is revoked. Lost phrase plus lost devices is lost data.

## How we'll know it works

- **Convergence tests (E12):** three simulated devices make random edits,
  receive each other's envelopes in random order, duplicated and delayed, and
  must end with the same projection, with the repair rules holding.
  Built in `crates/hermione-sync/tests/convergence.rs`; 300 seeds pass.
- **Crypto:** fixed test vectors for sealing, signing and the phrase; tests
  that a changed byte, a moved envelope or a wrong epoch is refused; fuzzing
  of the envelope parser.
- **Relay contract tests** run against both the hosted and the Docker relay.
- **Upgrade:** the B13 fixtures go through the first-device import, and the
  result must read back the same as the projection.

## What each Phase E item builds

| Item | From this design |
| --- | --- |
| E2 | the documents, the mapping, Rust writing values into them, the projection and the repair step |
| E3 | envelopes: sealing, signing, sequence numbers, padding |
| E4 | the relay and its Docker image |
| E5 | keys in the keychain, the recovery phrase, QR pairing |
| E6 | the device list, revoking, key epochs |
| E7 | Nearby devices over TCP and a UDP beacon (`nearby.rs`) |
| E8 | the status icon (synced, syncing, n waiting, error, last heard from) |
| E9 | side-by-side view when two devices wrote the same page at once: both edits merge, and one device keeps each side's text in the page history, marked `conflict` (`PageConflict`, `exchange::keep_conflicts`) |
| E10 | sealed attachments, fetched when opened |
| E11 | snapshots and dropping old log entries |
| E12 | convergence tests |
| E13 | the one-time import |

## Alternatives we turned down

- **A server that can read the data** (Zero, Electric, PowerSync, Instant):
  simpler sync, but it breaks the promise that only your devices can read it.
- **Automerge's own encryption (Keyhive) now:** the right long-term answer,
  and it would bring sharing with other people, but it's still alpha. We
  adopt it when it's stable; the vault key and devices map onto it.
- **iCloud Drive syncing the file:** free and built in, but it replaces whole
  files and creates conflicted copies, and it's Apple-only.
- **Peer to peer only:** phones drop background connections, so two devices
  are rarely awake together. Direct Wi-Fi sync is a bonus on top of the relay.

## Open questions for the owner

1. Where the hosted relay runs (Canada for Canadian customers?) and what
   storage a Pro plan includes.
2. Whether sharing with other people is needed before Keyhive is stable; if
   so, it needs its own design (per-project keys sealed per person).
3. Whether to offer iCloud as a free, Apple-only route besides the paid relay.
