# Launch audit, 28 November 2026

A full pass over Hermione before its public launch: the code, the builds, the
AI model and its numbers, the docs, the GitHub repository, the Hugging Face
model page and the portfolio. Every finding names the file it is about and is
ranked by how much it matters for the launch.

**Verdict.** The product is real and unusually well built for one person: about
32,000 lines of TypeScript and 18,000 of Rust, 174 TypeScript tests and 36 Rust
tests that all pass, a hand-rolled Mermaid renderer, a signed model pipeline, and
an assistant that gets 93% of held-out requests exactly right on a 2B model. What
stood between it and a launch was packaging, not product: the download people
would get was a different, older app than the one the docs describe, the desktop
build was broken, and the model had no page. This audit fixes the first two and
writes the third.

## How this was checked

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | passes |
| `pnpm typecheck` | passes |
| `pnpm test` | 174 tests, 0 failures (27 + 99 + 48 across packages) |
| `cargo test` in `crates/hermione-store`, `hermione-sync`, `hermione-relay` | 36 tests, 0 failures |
| `pnpm build` (Vite app) | passes; one chunk over 500 kB (see P2-4) |
| `pnpm desktop:build` | **failed**, fixed in this branch (see P0-2) |
| `pnpm audit --prod` | no known vulnerabilities |
| Every view opened in light and dark at 2x | 84 screenshots, all rendered without console errors (`apps/app/e2e/docs-shots.spec.ts`) |
| Assistant driven end to end in a browser | create, six-step plan, apply, undo all work (`apps/app/e2e/film-record.spec.ts`) |
| Bundled `llama-server --version` from the built app | `1.1.0-dev (build 12823)`, runs |
| Model numbers | read from `ml/out/runs/*/trained.json` and `base.json`, 500 rows each |

## Scorecard

| Area | Grade | One line |
| --- | --- | --- |
| Product breadth | A | 40+ shipped capabilities from `docs/plan.md`, most of a Jira + Confluence loop |
| Code quality | A− | One reducer core, typed tool catalogue shared by UI, model and training data |
| Tests | B+ | Strong unit and e2e coverage; desktop covered by a smoke script only |
| Security | A− | Tight Tauri capabilities, SSRF guard, signed model list, reviewed in `docs/security-review.md` |
| AI | A− | 47% → 93% exact match; the 4B run failed for a template reason, now explained |
| Release engineering | D → B | The public download was stale and the build was broken; both fixed here, not yet published |
| Docs | C+ → A− | Thorough but uneven and out of date in places; rewritten in this branch |
| Distribution (GitHub, Hugging Face, portfolio) | D → B+ | Private repo, no model card, showcase not on `main`; prepared here, awaiting your go |

## P0: blocks the launch

**P0-1. The public download is not this app.** The `v0.2.0` release
(`Hermione_0.2.0_aarch64.dmg`, 46 MB) was built at commit `0106895`, before the
Node sidecar was removed (`921248e`) and before 98 later commits. The installed
copy in `/Applications` still carries a 107 MB `node` binary and a `server/`
folder. Spotlight, the visual editor, diagrams, reports, imports, workflow and
automation rules, goals and the 21-tool assistant with the bundled model runtime
are all missing from what a visitor downloads, while the README and docs describe
them. *Fixed in this branch:* the desktop version is now `0.3.0`
(`apps/desktop/src-tauri/tauri.conf.json`, `Cargo.toml`, `package.json`, the
in-app changelog in `apps/web/lib/changelog.ts`) and `pnpm desktop:build`
produces `Hermione_0.3.0_aarch64.dmg` (19.7 MB). *Still yours to do:* tag
`v0.3.0` and publish the release (CI's release job builds and drafts it).

**P0-2. `pnpm desktop:build` was broken.** `apps/desktop/scripts/llama.json`
pinned llama.cpp to `"latest"`, and in November 2026 the latest release became a
marker release with no binaries, while real builds moved from `.zip` to
`.tar.gz`. The script then failed with "No macOS arm64 build". A second failure
hid behind it: Node 26's `cpSync` with `dereference` treats a symlinked dylib as
a directory. *Fixed:* the tag is pinned to `b12823`, both archive formats are
read (`apps/desktop/scripts/stage-llama.mjs`), and symlinks are resolved with
`realpathSync` + `copyFileSync`.

**P0-3. The model has no page.** `huggingface.co/ansarbuilds/hermione-models`
holds the two GGUF files and nothing else: no README, no licence tag, no base
model, no numbers, no usage. To anyone who finds it, it looks abandoned, and the
Hub cannot show the Apache-2.0 licence or link the base model. *Prepared:*
`ml/MODEL_CARD.md`, ready to upload as the repo's `README.md` once you say so.

## P1: fix before or right after launch

**P1-1. The bundle carried three copies of every llama.cpp library.** Every
dylib was copied under all three of its names (`libggml.dylib`,
`libggml.1.dylib`, `libggml.1.1.1.dylib`), plus libraries for tools Hermione
never runs (bench, perplexity, quantize, cli). *Fixed:* the staging script walks
`otool -L` from `llama-server` and copies only what it links, under the name it
links. The app went from 97 MB to 53 MB and the DMG from 34 MB to 20 MB.

**P1-2. The GitHub repository is private.** The README says so on line 7, and
every docs link, badge and "download" button on the portfolio points at a page
visitors can't open. The repo also has no topics and no homepage link. *Prepared,
not done:* making it public is your call; the topics and homepage are listed in
the launch checklist at the end.

**P1-3. The builds are ad-hoc signed.** `codesign -dv` reports
`Signature=adhoc`. Gatekeeper refuses a downloaded copy until the person
right-clicks → Open, which `docs/install.md` explains, but it costs trust at the
first moment. Needs an Apple Developer ID ($99/year); `docs/desktop-release.md`
already has the CI steps waiting for the certificate.

**P1-4. Docs say things the code no longer does.** Corrected in this branch:
- `docs/parity.md`, `docs/install.md`, `docs/ai-assistant.md` and
  `docs/training-on-a-mac.md` said Hermione AI "needs `brew install llama.cpp`
  until it's bundled". It is bundled; Homebrew is now only a fallback.
- `docs/parity.md` called it "a 16 MB app". It is 53 MB, because it carries the
  model runtime.
- `docs/build-cost.md` said "+45.4% over base". The gain is 45.4 **percentage
  points** (47.2% → 92.6%), which is a 96% relative improvement.
- `docs/technical-deep-dive.md` and `docs/how-it-works.md` point at
  `Hermione_0.2.0_aarch64.dmg` and "Release v0.2.0".
- `PRODUCT.md` lists search and sprint planning as out of scope; both shipped
  long ago.

**P1-5. Pro and the public weights pull in different directions.** `docs/pro.md`
sells Hermione AI as the Pro feature, but both GGUFs are public on Hugging Face
under Apache-2.0 and the app's "bring your own model" setting is free, so anyone
can point the free tier at the same file. That may be exactly what you want: open
weights are good marketing, and Pro then sells convenience, hosting and sync. But
decide it on purpose, and make the docs say it plainly. The launch film says
"free and open source", which is true of the app and the weights, not of the
one-click Pro download.

**P1-6. Pro can't be bought yet.** There is no checkout: **Get Pro** opens the
Pro docs page (`HERMIONE_CHECKOUT_URL` is unset), and keys are issued by hand
with `scripts/license.mjs`. The docs site and launch page say "coming soon" for
purchase rather than implying a store. Pick a merchant of record (Polar fits an
open-source project; `docs/pro.md` compares them), set the checkout URL, and add
the webhook that signs and emails keys.

## P2: worth doing soon

**P2-1. The 4B model looked like a worse model; it is a parsing failure.**
`hermione-4b` scored 74.8% against 92.6% for 2B. The misses in
`ml/out/runs/hermione-4b/run-tail.log` are almost all empty answers ending in a
stray `</tool_call>`: Qwen3-4B-Instruct-2507's chat template emits tool calls in
a shape `llama-server --jinja` did not parse back into `tool_calls`, so correct
calls scored as no call. The fix is in serving (a matching template, or parsing
`<tool_call>` blocks from content in `askModel`), not more training. The docs now
say this instead of implying 4B is weaker.

**P2-2. The assistant's weakest request kinds.** From the 2B eval: due dates
(9/15 right), vague requests (22/27) and creating issues (61/70) lose the most
points. More generated examples of relative dates ("a week from Tuesday", "end of
next sprint") are the cheapest next gain.

**P2-3. Two interfaces in one repo.** `apps/app` (Vite) is the shipped
interface, but it imports `apps/web`'s components through a module-swapping Vite
plugin (`apps/app/vite.config.ts`), and `apps/web` still runs as a Next.js app
with its own e2e suite. It works and is well commented, but contributors will
find it confusing. Either fold `apps/web/components` into a `packages/ui`, or say
in `CONTRIBUTING.md` which app to change. `packages/db` is unused and can go.

**P2-4. One 597 kB entry chunk.** `pnpm build` warns that `index-*.js` is
597 kB (190 kB gzipped). The desktop app loads it from disk, so it is not slow
today, but splitting the Markdown editor, charts and settings out of the entry
would help the browser build and start-up.

**P2-5. Reports show a dash on fresh data.** On the sample workspace "Median
cycle time" reads "–" because no issue has both a start and a finish in range. A
short "Finish an issue to see this" would read better than a dash.

**P2-6. The desktop shell has no automated UI test.** The Tauri side is covered
by `pnpm smoke` (start the built app on old data), but nothing clicks through the
packaged window. That is acceptable now; it matters once Spotlight and the model
runtime get more logic.

## What is notably good

- **One tool catalogue drives everything.** `packages/core/src/assistant/tools.ts`
  defines the 19 workspace tools once; the pattern engine, the local model's
  tool schema and the training data (`pnpm ai:schema` → `ml/tools.json`, checked
  in CI) all come from it, so the model is trained on exactly what it runs.
- **The assistant answers instantly without a model.** `engine.ts` handles common
  sentences with patterns, offline, and only hands the rest to the model. Writes
  that touch many issues become a plan you tick through, and archive and
  complete-sprint ask first.
- **The model supply chain is careful.** The model list is Ed25519-signed with an
  offline key, the app checks the signature against keys compiled into both the
  TypeScript core and the Rust shell (a test fails if they drift), and every GGUF
  is checked against its SHA-256 before it loads.
- **The web tools leak as little as they can.** `checkPageUrl` allows https only
  and refuses local and private addresses, and the Rust side re-checks the
  resolved address before it connects.
- **Data safety is tested, not promised.** Upgrade fixtures from every old data
  format, a restore drill, 30-day trash, 30-step undo history, daily backups.

## Launch checklist (in order)

1. Merge `launch/audit-docs-film` into `main`.
2. Tag `v0.3.0` and let CI draft the release, or upload the local
   `Hermione_0.3.0_aarch64.dmg`, then publish it.
3. Upload `ml/MODEL_CARD.md` as `README.md` to `ansarbuilds/hermione-models`.
4. Make `ansarbuilds/Hermione` public. Set its homepage to
   `https://ansarbuilds.dev/hermione/` and topics to `local-first`,
   `project-management`, `kanban`, `tauri`, `rust`, `llama-cpp`, `on-device-ai`,
   `fine-tuning`, `macos`.
5. Merge the portfolio branch `hermione-launch` (launch page and docs site).
6. Post the film.
