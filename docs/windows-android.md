# Windows and Android

What it actually takes to ship Hermione off the Mac. This is a plan, not a
build: nothing here is in the app yet. Checked against the repo and against
Microsoft and Google's current rules (December 2026).

## Where the repo is today

- **Windows already builds.** `.github/workflows/ci.yml` runs the desktop job
  on `windows-latest` as well as `macos-latest`. The Windows output is an
  `.msi` and an NSIS `.exe`, uploaded as the artifact `hermione-windows-latest`.
- **The release does not publish it.** The tag's release job downloads only
  `hermione-macos-latest` and drafts the Mac `.dmg`. The Windows files stay in
  the Actions artifact until someone attaches them.
- **The Mac build is not a Windows build.** Hermione AI's bundled runtime is
  Mac-only (`docs/desktop-release.md`). On Windows the assistant needs a model
  server the user runs. The data folder, undo and backups have not been tried
  on Windows 11.
- **Android is not started.** There is no `tauri android init` project, no
  mobile layout, and no Play listing. The app shell is a desktop sidebar.

## Windows

### 1. Publish the build CI already makes

Smallest change that puts a download in front of someone:

1. In the release job, also download `hermione-windows-latest`.
2. Pass the `.msi` and `.exe` to `gh release create` next to the `.dmg`.
3. Say on the release page that the assistant's bundled model is Mac-only, and
   that Windows will warn (see below) until the installer is signed.

Do this only after one real pass on Windows 11: install, open an existing
data folder, create an issue, undo it, quit and reopen. Paths and the bridge
socket are the likely breaks; the socket length limit already shows up on Mac
when the path is long.

### 2. Signing, and what it does not buy

An unsigned installer gets "Windows protected your PC". The user has to choose
More info, then Run anyway. A self-signed certificate does not change that.

Microsoft's own comparison (Learn, "Code signing options for Windows app
developers", December 2026):

| Route | Cost | SmartScreen on a new app |
| --- | --- | --- |
| Microsoft Store, shipping MSIX | Free. Microsoft re-signs the package. A Store developer account is free. | No warning. |
| Azure Artifact Signing (was Trusted Signing) | About $9.99 a month. Individuals: USA and Canada only. Organisations: USA, Canada, EU, UK. | Warning until the publisher builds a reputation. Not accepted for Store. |
| OV certificate (DigiCert, Sectigo and the like) | About $150–300 a year, worldwide. | Same warning until reputation builds. Your name shows instead of "Unknown publisher". |
| EV certificate | $400 a year and up. | No better than OV. EV stopped skipping SmartScreen in 2024. Not worth it for that. |

Reputation is downloads, not the price of the certificate. Microsoft says a
new signed file can still warn until it has "several weeks and hundreds of
clean installs", and that reputation carries across versions only when they
share a publisher identity. Unsigned, every version starts from zero.

**Recommendation.** For a first public Windows build, ship the unsigned
installer from GitHub with the More info / Run anyway step written on the
download page, the same way the Mac build says Control-click → Open. Buy a
certificate when Windows downloads are real: Artifact Signing if the publisher
is eligible, otherwise an OV certificate. Skip EV. Move to the Store (MSIX,
so Microsoft signs it) only if a Store listing is worth the packaging work;
Tauri's default output is MSI and NSIS, not MSIX.

### 3. Order of work

1. Install the current CI artifact on Windows 11 and write down what breaks.
2. Fix those, then attach the installers to the draft release.
3. Sign once there are users to build a reputation with.

## Android

Android is a different app, not a checkbox on the desktop build.

### What blocks it

- **No Node on the device.** The desktop app still leans on a bundled runtime
  in places. Android has to run on the Rust store (`crates/hermione-store`)
  and Tauri commands only. iPad (AB-14) has the same wall, so that move should
  happen once and serve both.
- **The assistant runtime is Mac-only.** A phone build ships without the local
  model, or it downloads one. Play's policy on on-device ML and "download
  model" wording needs a pass before the listing, same as the App Store note
  on AB-14.
- **The layout is a desktop sidebar.** A phone needs a small set of tabs
  (Today, Board, Search, capture) and touch actions instead of drag-and-drop.
  The board already has a Move menu on each card; that is the action to keep.
- **Play's target API.** From 31 August 2026, new apps and updates must target
  Android 16 (API 36). Tauri's Android default `minSdkVersion` is 24, which is
  fine; `targetSdkVersion` has to be raised to 36 before submission. Confirm
  the current number in Play Console, since Google moves this every summer.

### What it costs and requires

- A Play Console account. The registration fee is a one-time USD 25; confirm
  it in Play Console before paying, and allow time for identity verification.
- An upload key and Play App Signing. Tauri's publish guide
  (`https://v2.tauri.app/distribute/google-play/`) is the path: `tauri android
  init`, then `pnpm --filter @hermione/desktop exec tauri android build -- --aab`.
- Closed testing before production. New personal accounts have to run a closed
  test with a minimum number of testers for a set number of days. The exact
  numbers change; read the current Play Console requirement at submission time
  rather than trusting a blog.

### Order of work

1. Finish the Rust store path that AB-14 needs anyway. Android without it
   cannot start.
2. `tauri android init` on a branch, get the current UI opening on an emulator,
   and accept that it will look like a desktop site.
3. A phone layout for Today, Board and capture only. Leave Reports, Workload
   and the rest behind a "more" list.
4. Sign, build an AAB, run the closed test, then production.

Do not start Android before the Rust store move. Doing the UI first means
throwing it away when the data layer changes.

## Not in this plan

iPad and the E2EE sync (AB-14) are the other half of leaving the Mac. The
relay crates exist; they are not wired to the app. That is its own project,
and it is what makes a second device useful. Windows and Android above are
each usable alone, with no sync.
