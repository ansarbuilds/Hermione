# Where Hermione goes next

A plain-language plan: how Hermione works today, what to build next, and why,
with examples. It's based on the November 2026 research in
[research/2026-11-roadmap-research.md](research/2026-11-roadmap-research.md)
(sources, prices and the details are there). Numbers marked "about" are
estimates, not quotes.

## How Hermione works today

Think of Hermione as a small restaurant inside your Mac.

- **The dining room** is what you see: the board, issues, pages, the ⌘J
  assistant. It's a web page (built with Next.js and React) shown in a Mac
  window (built with Tauri).
- **The kitchen** is a small Node.js server packed inside the app. When you drag
  a card, the dining room sends an order to the kitchen, which updates your data
  and sends back the new board.
- **The pantry** is one file, `workspace.json`, in your data folder, plus daily
  backups and an undo history.

This is simple and fast, and it's why everything works offline. But it has two
limits that shape the whole plan:

1. **iPhones and iPads can't run the kitchen.** Apple doesn't allow an app to
   run its own Node.js server. So the mobile apps need the kitchen rebuilt in
   something that runs everywhere.
2. **One file can't be shared safely between devices.** If your Mac and iPad
   both change `workspace.json` while apart, one copy overwrites the other.
   That's why the docs say "only open it on one Mac at a time" today.

## The plan in one picture

| When (about) | Build | You get |
| --- | --- | --- |
| Now (done) | Hermione Pro: plans, licence keys, Hermione AI download, web answers | Something to sell |
| Months 1–2 | Move the "kitchen" into Rust; triage inbox; better quick capture | Faster app, ready for mobile |
| Months 3–4 | Sync engine, encryption, a small relay server | Sync between Macs (Pro beta) |
| Months 5–7 | iPad, then iPhone apps | Hermione everywhere, sold in the App Store too |
| Later | Windows (CI builds already), Android | The rest of the family |

## Step 1 — Sell what's ready (done in this release)

**What:** Settings → Plan shows Free and Pro (CA$10/month or CA$100/year). Pro
unlocks *Hermione AI* (a model that downloads once and runs on your Mac) and
*Hermione AI + Web*. Keys are checked on the Mac with no account.

**Why first:** it costs nothing to run and lets early fans support the project
while sync is built. Selling now also tells you whether people want it before
you spend months on sync.

**What you do next:**

1. Train the model (on RunPod or your MacBook Air,
   [training-on-a-mac.md](training-on-a-mac.md)) and publish the `.gguf`.
2. Open a store account (Polar or Paddle; Lemon Squeezy is closing). See
   [pro.md](pro.md).
3. Set the checkout link, build, release. Issue keys with
   `node scripts/license.mjs issue …` until a webhook does it for you.

**Example:** Priya buys Pro, pastes her key, picks *Hermione AI*, clicks
**Download model**. Two minutes later she types "the Safari one is urgent now,
give it to Sam" and it just works, even on a plane.

## Step 2 — Rebuild the kitchen in Rust (months 1–2)

**What:** move the data code (reading and saving issues, pages, undo, backups)
out of the Node server and into Rust, the language Tauri already uses. The web
page then talks to Rust directly. The Node server goes away.

**Why:** it's the one change that unlocks everything else.

- iPhone and iPad can run Rust; they can't run Node.
- The app gets smaller (the bundled Node runtime is most of today's download) and starts faster.
- Sync (step 3) needs the data in one place that every device runs.

**Example of the difference:** today, dragging a card asks the kitchen and
waits for the whole page to refresh. After this, the card moves instantly and
saves in the background, the way Linear feels.

**While you're in there (UI wins from the research):**

- **Triage inbox.** New work from quick capture, the assistant or (later) other
  devices lands in *Triage* first. You accept, assign or decline each item in
  one keystroke. *Why:* Linear's most-loved feature; without it, the backlog
  fills with junk.
- **Smarter quick capture.** ⇧⌘Space understands "Fix login bug tomorrow p1
  @sam #web" and fills the date, priority, person and label as you type, like
  Things and Todoist do.
- **The assistant shows its plan.** For anything touching more than a couple of
  issues, ⌘J shows "Here's what I'll do: 5 changes" with **Apply** and
  **Cancel**, and fields it changed get a small sparkle you can hover to see why.
  *Why:* the research found people trust AI that previews and can be undone,
  and dislike AI that just acts.
- **Glass on the frame, solid under the words.** Keep the glassy look for the
  sidebar and toolbars, but make cards and pages opaque. *Why:* see-through
  backgrounds under text failed contrast checks in Apple's own Liquid Glass
  betas.
- **"Move to…" on every card.** A menu alternative to dragging (it exists in the
  status menu; make it visible on touch screens). *Why:* accessibility rules
  (WCAG 2.2) and iPad use.

## Step 3 — Sync (months 3–4)

**What:** each device keeps its own full copy. When you change something, the
device records the change ("Priya moved HER-5 to Done at 10:02"), locks it in an
encrypted envelope, and drops it at a small relay server. Your other devices
pick up the envelopes and apply them.

**The key ideas, in plain words:**

- **Changes, not files.** Instead of copying the whole file around, devices swap
  small change notes. That's why two people (or your Mac and iPad) can edit
  offline and still end up with the same result. The library that does this
  merging is called a CRDT; the research recommends **Automerge** (with **Loro**
  as the backup choice).
- **The relay is blind.** Envelopes are locked on your device with a key only
  your devices have. The relay stores them but can't read them, like a post
  office that can't open letters. Costs about $5/month to run to start.
- **Pairing a new device:** scan a QR code shown on your Mac. You also get a
  12-word **recovery phrase** to write down. If you lose every device *and* the
  phrase, nobody (including us) can recover the data. That's the price of real
  privacy, and the app must say so plainly.
- **Nearby devices sync directly** over your Wi-Fi when they can (using Iroh),
  even without internet.

**Conflicts, explained:** if you rename an issue on your Mac and change its
priority on your iPad while offline, both changes are kept, because they touch
different fields. If you both rename it, the later one wins and the other shows
in the issue's history. For pages, if two people edit the same paragraph, you
see both versions side by side and pick.

**What sync status looks like:** one small icon: ✓ synced, ↻ syncing, a cloud
with a number when offline ("3 changes waiting"), or a red dot for an error.
No scary "You are offline" banner: offline is normal in a local-first app.

**Why this design:** it's the only one that keeps the promise "your data lives
on your devices" *and* makes Sync a service worth paying for. Services like
iCloud Drive syncing the raw file were considered and rejected: they corrupt or
duplicate the file when two devices write at once.

## Step 4 — iPad and iPhone (months 5–7)

**What:** the same app, built with Tauri for iOS, iPad first (keyboard, pointer
and the new iPadOS menu bar make it closest to the Mac). Then iPhone with a
simpler layout: Today, Inbox, Board, Search, and a big ＋.

**iPhone extras worth building:** widgets ("3 due today"), Siri and Shortcuts
("Add a bug to Hermione"), and the share sheet (share a link from Safari →
lands in Triage).

**Selling on iPhone:** in Canadian App Stores, Apple requires its in-app
purchase for subscriptions (Apple takes 15% for small developers), and the app
can't mention a cheaper web price. A Pro subscription bought on the web still
works in the app, as long as Pro is also offered in-app. So: offer both, and use
one Pro account for both.

**AI on iPhone:** the 2B model runs well on recent iPhones (about 60 words a
second on an iPhone 17 Pro with Apple's MLX). The app must work fully without
the model, and the button must say "Download model", not "install" (Apple
rejected an app for that word).

## Step 5 — Windows and Android

Windows already builds in CI; it needs signing and testing. Android comes after
iPhone with the same Tauri code. Google takes 10% of subscriptions (plus 5% if
you use its billing) in the US, UK and Europe from mid-2026; Canada's date isn't
announced.

## More ideas worth building (no extra infrastructure)

| Idea | Example | Why |
| --- | --- | --- |
| Voice capture | Hold ⌥, say "bug, export to CSV is slow, for Sam", let go | Todoist charges for this; whisper.cpp runs on-device |
| Semantic search | ⌘K "the Safari login thing" finds HER-12 "Auth fails on WebKit" | A tiny 33M-parameter model, no internet |
| Draft writing | "Write the retro for Sprint 4" makes a page from the sprint report | The model already knows the data |
| Weekly digest | Monday morning page: shipped, slipped, what's next | Turns history into something you read |
| Templates gallery | Bug triage, OKRs, release checklist projects | Faster first five minutes |
| Recurring issues | "Every Monday: update dependencies" | Common request in trackers |
| Founder pricing | First 500 subscribers keep their price forever | Rewards early fans without a lifetime deal that costs you later |

## Things to decide (yours)

1. **One plan or two?** Today it's one Pro plan at CA$10/month. The research
   also suggests *AI* at about CA$8 and *AI + Web* at about CA$12. One plan is
   simpler to start; you can split later.
2. **Which store:** Polar (licence keys built in) or Paddle (older, very
   established). Either handles tax.
3. **Run a search relay?** It makes *AI + Web* work with no setup, and costs
   about US$5 per 1,000 searches. Without it, users bring SearXNG or a Brave key.
4. **Trademark:** register the name and logo in Canada (CIPO) so forks can't sell
   "Hermione Pro".

## Things you have to do yourself

These need your accounts, money or signature:

- Apple Developer account (US$99/year) for signed Mac builds and the App Store.
- The store account and payouts; an accountant for GST/HST once you pass CA$30k.
- Backing up `~/.hermione-license/private.pem` (the key that makes licences).
- Training runs on RunPod (your card) and publishing the model.
