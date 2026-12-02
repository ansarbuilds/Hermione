# Installing Hermione

Hermione runs as a Mac app or in your browser from the source code. Your work is
saved in a file on your own machine either way: no account, no server.

- [Install the Mac app](#install-the-mac-app)
- [First launch](#first-launch)
- [Where your data lives](#where-your-data-lives)
- [Update](#update) · [Uninstall](#uninstall)
- [Run from source (browser)](#run-from-source)
- [Build the Mac app yourself](#build-the-mac-app-yourself)
- [Set up the AI assistant](#set-up-the-ai-assistant)
- [Troubleshooting](#troubleshooting)

## Install the Mac app

Requirements: macOS 11 (Big Sur) or later, Apple Silicon (M1 or newer).

1. Download `Hermione_<version>_aarch64.dmg` from the
   [Releases page](https://github.com/ansarbuilds/Hermione/releases).
2. Open the `.dmg` and drag **Hermione** into **Applications**.
3. Eject the disk image.

### Opening it the first time

Until the app is signed with an Apple Developer ID, macOS blocks it the first
time with "Hermione can't be opened because Apple cannot check it for malicious
software". To open it anyway:

1. In **Applications**, **right-click Hermione → Open**, then click **Open** in the dialog.
2. If there's no Open button: go to **System Settings → Privacy & Security**,
   scroll to the message about Hermione and click **Open Anyway**.

You only do this once. (Signed builds skip this step; see
[desktop-release.md](desktop-release.md).)

## First launch

Hermione asks four things the first time:

1. **Your name and nickname.** Your name goes on what you create; the nickname is
   your @mention.
2. **What you do and what you'll use it for.** This shapes the suggestions you see.
3. **Your look.** Light, dark, or match your Mac, and an accent colour.
4. **Where to start.** Explore the sample project (a sprint in progress, a
   backlog and a handbook, with you as the owner), or start a blank project.

Change any of it later under **Settings → You** and **Appearance** at the bottom
of the sidebar.

## Where your data lives

| Running as | Folder |
| --- | --- |
| Mac app | `~/Library/Application Support/com.ansarbuilds.hermione/` (or a folder you chose) |
| From source (`pnpm dev`) | the browser you open it in (IndexedDB); `pnpm dev:web` uses `apps/web/.hermione/` |

Inside it:

- `workspace.json` — all your projects, issues, sprints and pages
- `backups/` — a copy from the first change of each day, kept for 14 days
- `attachments/` — files attached to issues
- `undo.json` — the last 30 changes per project, for ⌘Z

**Back up or move:** Settings → Your data → *Export everything (JSON)*. In the
Mac app you can also point Hermione at a folder in iCloud Drive or Dropbox to
use the same workspace on several Macs (only open it on one at a time).

**Restore:** Settings → Your data → Daily backups → Restore.

**Start over:** quit Hermione and delete the folder, or use
Settings → Your data → *Reset the sample workspace*.

## Update

Use **Hermione → Check for Updates…** in the menu bar. If there's a new version,
download its `.dmg` and drag it into Applications, replacing the old app. Your
data is untouched because it lives outside the app.

## Uninstall

1. Quit Hermione and drag it from Applications to the Bin.
2. To remove your data too, delete
   `~/Library/Application Support/com.ansarbuilds.hermione/`.

## Run from source

Requirements: [Node.js](https://nodejs.org) 20.9 or later and
[pnpm](https://pnpm.io) (`npm install -g pnpm`).

```bash
git clone https://github.com/ansarbuilds/Hermione.git
cd Hermione
pnpm install
pnpm dev
```

Open <http://localhost:5173>. The first visit asks who you are, then opens your
workspace. This browser version keeps its data in the browser (IndexedDB), so
export a copy from **Settings → Your data** now and then; **Restore from an
export** there brings it into the desktop app. The older Next.js version runs
with `pnpm dev:web` on <http://localhost:3000>.

Useful commands:

```bash
pnpm test         # unit tests
pnpm typecheck
pnpm e2e          # browser tests + accessibility scan of the desktop app's pages (uses your installed Chrome)
pnpm e2e:web      # the same tests on the Next.js version (stop pnpm dev:web first)
pnpm build        # static build of the app (apps/app/dist), the same files the desktop app ships
pnpm build:web    # production build of the Next.js version
```

## Build the Mac app yourself

Also needs [Rust](https://rustup.rs) (`curl https://sh.rustup.rs -sSf | sh`) and
the Xcode command-line tools (`xcode-select --install`).

```bash
pnpm desktop        # the desktop window on the app's dev server (apps/app, port 5173)
pnpm desktop:build  # make Hermione.app and the .dmg
```

The app is the single-page app in `apps/app`, bundled inside; your data is
saved by Rust, so nothing else runs in the background. The build downloads
llama.cpp's `llama-server` once (checksum-verified) for Hermione AI; set
`HERMIONE_SKIP_LLAMA=1` to build without it. Output:
`apps/desktop/src-tauri/target/release/bundle/` (`macos/Hermione.app` and
`dmg/Hermione_<version>_aarch64.dmg`).

Signing, notarizing, publishing releases and Windows builds:
[desktop-release.md](desktop-release.md).

## Set up the AI assistant

Press **⌘J** anywhere in a project and type what you want: "create a bug: export
fails, high priority, for @priya", "plan the next sprint with 20 points", "make
the text bigger". It works out of the box with the built-in engine.

To add your own model for everything else, run a local model server and connect it:

```bash
brew install llama.cpp
llama-server -m hermione-2b-v2-Q4_K_M.gguf --jinja --port 8080
```

Then **Settings → Assistant → Your model**, address `http://127.0.0.1:8080`,
**Test connection**, **Save**. Ollama works too (`http://127.0.0.1:11434`).
Training your own model: [ai-assistant.md](ai-assistant.md) (RunPod) or
[training-on-a-mac.md](training-on-a-mac.md) (your MacBook).

With **Hermione Pro**, choose **Hermione AI** instead and click
**Download model**; Hermione runs it for you with the llama.cpp runtime built
into the app, so there is nothing else to install. See [guide/pro.md](guide/pro.md).

## Troubleshooting

**The window says the data folder could not be opened.** Check that
`~/Library/Application Support/com.ansarbuilds.hermione` (or the custom folder
you chose in Settings → Your data) is writable and not locked by another copy of
Hermione. Quit and reopen.

**"Hermione is damaged and can't be opened."** The download was quarantined.
Run `xattr -dr com.apple.quarantine /Applications/Hermione.app` in Terminal,
then open it again.

**My changes from another window don't show.** They appear within a few seconds;
switch back to the window to refresh immediately.

**The assistant says it can't reach my model.** Check the server is running
(`curl http://127.0.0.1:8080/v1/models`) and the address in Settings matches.

**`pnpm dev` says the port is in use.** Something else is on 5173 (perhaps
`pnpm desktop`, which uses the same server); stop it or run
`pnpm --filter @hermione/app exec vite --port 5174`.
