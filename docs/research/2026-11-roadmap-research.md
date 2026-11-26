# Rebuild Hermione's core in Rust, then sell services

Hermione's next year depends on one refactor. The Node sidecar and the Next.js server actions have to go, because iOS cannot run them. Mobile, sync, in-app purchase and on-device AI all sit on top of that change. Once it is done, the recommended stack is a Rust core inside Tauri 2 on every platform. That core runs **Automerge 3.x** (Loro 1.11 as fallback) over a SQLite read-projection. Sync uses an **append-only, client-encrypted change log** carried by a tiny self-hostable blind relay (about $5/month), with Iroh 1.0 for LAN sync and CloudKit as an optional Apple-only mailbox. Commercially, keep every line of code Apache-2.0. Charge for things that cost money to run: the hosted relay, signed and auto-updating builds, hosted model downloads and a web-search proxy. Protect the name with a trademark policy, not a licence change. On iPhone and iPad in Canada you **must** offer In-App Purchase. Apple's Small Business Program takes 15%, and outside the US storefront the app may not mention or link to a cheaper web price. A subscription bought on the web can still unlock the app, as long as IAP is also offered (guideline 3.1.3(b)). On the web, Paddle, Polar or Stripe Managed Payments act as merchant of record. They take GST/HST/QST and foreign VAT off your hands, but their fixed ~50¢ fee eats about 10–12% of a CAD $10 monthly charge, so push annual plans. For AI, the uncommitted training kit has already moved to Apache-2.0 **Qwen3.5-2B / Qwen3-4B** bases. That is correct: Qwen2.5-3B is research-only and cannot be sold. The kit trains on a 16 GB MacBook Air with MLX QLoRA, ships GGUF to llama.cpp on the Mac, and ships MLX to iPhone. On the UI side, the biggest gaps against Linear and Things are a **triage inbox**, **global natural-language quick capture**, and a **plan-then-apply assistant with per-action undo**. Rough total effort for one or two developers is **4–7 months to a Mac + iPad + iPhone beta with E2EE sync**.

## Sync works only if the relay is blind and the CRDT runs in Rust

Local-first sync libraries split into two camps, and only one fits Hermione. Server-authoritative engines all assume a central database that can read the data: Zero, Electric, PowerSync, LiveStore, Instant and the dormant Triplit. Zero, for example, needs Postgres plus its zero-cache server ([Zero 1.0 notes](https://zero.rocicorp.dev/docs/release-notes/1.0)). Triplit was acquired by Supabase in October 2025 and appears untouched since ([Supabase](https://supabase.com/blog/triplit-joins-supabase)). Embeddable document CRDTs (Automerge, Loro, Yjs) need no server at all. Jazz and Evolu ship E2EE built in ([Jazz FAQ](https://classic.jazz.tools/docs/react/reference/faq); [Evolu privacy](https://evolu.vercel.app/docs/privacy)), but they are JavaScript-only and tie you to their frameworks and relays.

**Automerge 3** is the stronger long-term bet. Its 3.0 release cut memory from about 700 MB to about 1.3 MB on a Moby-Dick-sized text, removing its historic weakness ([Automerge 3.0](https://automerge.org/blog/automerge-3/)). Through 2026 it shipped hardened sync servers, authorship tracking (3.5.0) and an **automerge-repo 3.0 alpha built on Subduction**. The Keyhive/BeeKEM group-encryption work behind it has been peer-reviewed for USENIX Security '26 ([Automerge blog](https://automerge.org/blog/); [USENIX prepub](https://www.usenix.org/system/files/conference/usenixsecurity26/sec26_prepub_knabenhans.pdf)). The catch is maturity: Keyhive is pre-alpha and the keyhive repo package is alpha ([Ink & Switch](https://www.inkandswitch.com/project/keyhive/)), so **do not build v1 on Automerge's native E2EE**. Plan to adopt it later. **Loro 1.10/1.11** is faster and has native Tree and MovableList types that suit wiki hierarchy and kanban ([PyPI loro](https://pypi.org/project/loro/)). However, its Swift bindings still call themselves "experimental" ([loro-swift](https://github.com/loro-dev/loro-swift)), and it has no relay or E2EE story of its own.

Because the relay must stay blind, Hermione cannot run the normal CRDT sync protocol against the server: a server cannot compute "what you are missing" over ciphertext. Copy what Evolu and Anytype do instead. The relay stores an **append-only log per document** (`docId → [seq, ciphertext]`), and clients pull everything after their last sequence number, decrypt it and merge. Every so often a client uploads an encrypted compacted snapshot so old entries can be dropped. Key handling should follow Obsidian Sync and Anytype ([Obsidian security](https://obsidian.md/help/sync/security); [any-sync](https://tech.anytype.io/any-sync/overview)):

- a per-vault symmetric key encrypts each chunk with XChaCha20-Poly1305 or AES-256-GCM, using docId and seq as associated data;
- Ed25519 device keys sign every change so nobody can forge one;
- the key lives in the Keychain;
- new devices pair by QR code;
- setup forces the user to save a recovery phrase.

Both Obsidian and Anytype state bluntly that a lost key means lost data, and Hermione should too.

Transports should be layered, not chosen once. **Iroh 1.0** (June 2026) gives key-addressed QUIC with hole-punching and Swift/Kotlin bindings, which is good for Mac-to-iPad sync on a LAN ([Iroh 1.0](https://iroh.computer/blog/v1)). P2P alone fails for phones, though, because iOS kills background connections, so an always-on relay is still needed. **CKSyncEngine** turns CloudKit into a free, server-less mailbox for encrypted blobs on Apple devices, and it can be reached from Rust through `objc2-cloud-kit` ([WWDC23 10188](https://developer.apple.com/videos/play/wwdc2023/10188/); [docs.rs](https://docs.rs/objc2-cloud-kit/0.3.2/src/objc2_cloud_kit/generated/CKSyncEngine.rs.html)). It is Apple-only, so it cannot be the sole transport once Windows and Android arrive. Avoid live iCloud Drive file sync of the JSON file: it replaces whole files, creates conflicted copies and evicts files to placeholders. iCloud Drive is fine for backups.

The data model needs these changes before any of this works:

- Convert arrays of records into **maps keyed by UUID**.
- Store kanban order as **fractional-index strings in a last-writer-wins field**, with random jitter so concurrent inserts don't collide.
- Use CRDT text only for issue descriptions and wiki bodies. Every short field (title, status, assignee) is last-writer-wins.
- Give each wiki page its own document so history growth stays bounded.
- Keep attachments out of the CRDT as content-addressed encrypted blobs.
- Run the JSON importer **exactly once**, on the first device. Other devices join by pulling; re-importing creates duplicate entities that can't be merged away.
- Replace snapshot undo with CRDT-native undo of the local actor's own operations.
- Make schema changes additive and idempotent.

The effort figures below are judgement from the research notes, not published case studies. No production Tauri 2 iOS app with a Rust Automerge core was found to benchmark against.

| Workstream | Estimate (1–2 devs) |
|---|---|
| Data model (maps, ranks, ids), one-shot importer, SQLite projection | 3–5 weeks |
| Move data layer out of Node server actions into Rust/Tauri commands | 4–8 weeks |
| CRDT integration, local undo, "changed on iPhone" history | 3–4 weeks |
| E2EE: keys, Keychain, QR pairing, recovery phrase, signed AEAD log | 3–4 weeks |
| Blind relay (log + blobs, device-key auth, compaction, Docker) | 2–3 weeks |
| Attachments; optional Iroh LAN sync | 2–4 weeks |
| **Running total to a Mac + iPad + iPhone sync beta** | **~4–7 months** (includes mobile work below) |

Running cost is small. A blind relay for early users fits on a $4–6/month VPS or a free-tier Cloudflare Worker with R2 storage. That price comes from the research notes and was not re-checked against a 2026 price page.

## Mobile ships on Tauri 2, and Canadian storefronts force In-App Purchase

Tauri 2 mobile is production-capable but thin. The team said at the 2.0 release candidate that mobile was not the headline feature and that some plugins had not been ported ([Tauri 2.0 RC](https://v2.tauri.app/blog/tauri-2-0-0-release-candidate/)). In 2026 at least one team chose Capacitor over Tauri, citing webview inconsistencies and the thin plugin ecosystem ([ADR-001](https://sca-docs.pages.dev/decisions/001-use-capacitor-over-tauri)). Those objections mostly concern camera, Bluetooth and push plugins, which a project tracker doesn't need. Hermione's strongest argument for Tauri is one toolchain with `#[cfg(mobile)]` branches and the same Rust commands as desktop. The fallback is now cheaper than it used to be: Capawesome's Capacitor-Tauri platform lets a Capacitor mobile project keep Tauri for desktop ([Capawesome](https://capawesome.io/docs/blog/announcing-the-capacitor-tauri-platform/)). Expo DOM components and SwiftUI would each mean a second UI tree, which isn't realistic for one or two people ([Expo DOM components](https://docs.expo.dev/guides/dom-components/)).

The work order is:

1. Put a thin TypeScript repository interface between the UI and storage.
2. Build the Tauri app as a static-export SPA. Next.js static export cannot run server actions; that limitation is from framework knowledge and should be checked against the Next.js 16 docs.
3. Route all file I/O through Rust commands, with atomic temp-file-plus-rename writes, because iOS can kill the app at any moment.
4. Drop the Node sidecar on desktop too. Every platform then shares one build, and notarisation gets simpler.
5. Ship iPad first.

To avoid rejection as a "repackaged website" under guideline 4.2, use native menus, keyboard shortcuts, the share sheet and widgets. Two community IAP plugins exist. `tauri-plugin-apple-iap` 1.0 wraps StoreKit 2 ([docs.rs](https://docs.rs/crate/tauri-plugin-apple-iap/latest)). `tauri-plugin-iap` 0.8 covers StoreKit, Play Billing and the Microsoft Store, though early versions warned against production use ([docs.rs](https://docs.rs/crate/tauri-plugin-iap/0.8.0/source/README.md)).

The App Store rules leave little room ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)):

- **3.1.1:** a subscription that unlocks features (sync, AI) must use IAP. Licence keys and QR codes may not unlock features.
- **Anti-steering:** outside the US storefront, the app may not contain buttons, links or calls to action pointing to other purchase methods. You may still email customers about them.
- **3.1.3(b) Multiplatform Services:** the app may unlock purchases made on your website, but only if the same items are also sold through IAP.
- **No exemptions:** a project tracker is neither a "reader" app nor a free companion app.

Canada has no special entitlement, so the rest-of-world rules apply. A January 2026 abuse-of-dominance application by CIPPIC at the Competition Tribunal has produced no ruling ([Do Not Pass Go](https://www.donotpassgo.ca/p/a-canadian-court-challenge-aims-to)). The rules follow the customer's storefront, not your location. That means one build can show a "Subscribe on web" button only when the StoreKit storefront is the US. US link-outs are currently commission-free. The Ninth Circuit allowed Apple a "necessary costs" fee on remand, and in August 2026 Apple proposed 15% (5% for small developers); no final rate has been set ([Fenwick](https://www.fenwick.com/insights/publications/ninth-circuit-largely-upholds-ruling-in-epic-v-apple); [iPhone in Canada](https://www.iphoneincanada.ca/2026/08/14/apple-proposes-15-cut-purchases-outside-app-store/)). The Small Business Program rate is **15%** ([Apple SBP](https://developer.apple.com/app-store/small-business-program/)), so a CAD $10 IAP nets about CAD $8.50, and Apple remits the sales tax.

Google Play changed its fee structure on 30 June 2026. It now charges a 10% service fee on auto-renewing subscriptions plus a 5% fee when you use Play Billing. This started in the US, UK and EEA, with "later phases" for other countries ([Android Developers Blog](https://android-developers.googleblog.com/2026/06/play-expanded-billing.html)). Canada's date is unconfirmed. Assume the familiar ~15% until Google publishes it.

On-device AI adds its own review risk. PocketPal AI and PocketModel download GGUF weights in-app and are live on the App Store ([PocketPal](https://apps.apple.com/us/app/pocketpal-ai/id6502579498)). But Apple used guideline 2.5.2 against Replit and Vibecode in March 2026 ([Gadget Hacks](https://apple.gadgethacks.com/news/apple-app-store-takedown-lawsuit-explained-guideline-252-and-ai-dev-apps/)), and one app was rejected simply for saying "install" in its UI ([forum 826166](https://developer.apple.com/forums/thread/826166)). To stay clear:

- label the button "Download model (1.4 GB)", never "install";
- keep weights as inert data, with no scripts or plugins;
- make the app fully usable before any download;
- explain all of this in the review notes.

The research notes' unsourced estimate is **about 2–3 months to a first iPad/iPhone release**: static export and storage interface 2–4 weeks, touch and layout polish 2–4 weeks, StoreKit plus entitlements 1–2 weeks, review 1–2 weeks. Android adds 2–4 weeks on the same codebase. Windows is mostly covered by Tauri already. This overlaps the sync total in the previous section.

## Sell the conveniences: annual plans, a merchant of record, never a licence change

The closest models are Obsidian, whose core app is "Free without limits" with Sync at USD $4–5/month and an optional, feature-free commercial licence ([Obsidian pricing](https://obsidian.md/pricing)), and Zed Pro at USD $10/month with hosted AI ([yixscout](https://yixscout.com/resources/columns/zed-pricing), aggregator). CAD $10 is roughly USD $7, which sits between the two. That is defensible for sync plus local AI plus signed builds. Changing the licence to Sentry's FSL or to BUSL would make Hermione "fair source", which is not open source ([Sentry](https://blog.sentry.io/introducing-the-functional-source-license-freedom-without-free-riding)). It would break the core promise and invite the kind of criticism The Register aimed at FSL ([The Register](https://www.theregister.com/2023/11/24/opinion_column)). Sentry itself protects its name through trademark, separately from the code licence ([Sentry licensing](https://open.sentry.io/licensing)). Hermione should do the same:

- Add a TRADEMARKS.md: forks must rename and use their own logo.
- Check the name with CIPO before filing. "Hermione" may collide with existing marks.

**Licence keys in an open-source app are honour-system speed bumps.** Anyone can delete the check from the source, so only server-side features are truly enforceable: the relay, the update feed, gated weight downloads and the search proxy. Build entitlements on top of those, and keep the system cheap:

1. The payment webhook writes an entitlement to a small server.
2. The app signs in by email magic link and receives an Ed25519-signed token containing `{plan, devices, exp: +30d}`.
3. The app verifies the token offline with an embedded public key and refreshes it every 7–14 days, with a 14–30 day offline grace period.
4. On expiry it turns off only the paid conveniences and **never locks local data**.

Keygen sells this pattern as signed licence files ([Keygen](https://keygen.sh/docs/api/cryptography)). Polar includes licence keys with activation limits ([Polar docs](https://polar.sh/docs)). The same entitlement server should also check App Store transactions so one account works everywhere.

For web sales, use a merchant of record. **Lemon Squeezy is closed to new sellers and shuts down 31 March 2027** ([Lemon Squeezy](https://www.lemonsqueezy.com/blog/2026-update)).

| Provider | Fee | Fit for Hermione |
|---|---|---|
| Stripe Managed Payments | 3.5% on top of Stripe processing ([Stripe](https://support.stripe.com/questions/managed-payments-pricing)) | Canada-eligible seller; has a "downloaded AI" tax code; Checkout/Payment Links only; **no licence keys** ([eligibility](https://docs.stripe.com/payments/managed-payments/eligibility)) |
| Polar | 5% + 50¢ (Starter), +1.5% non-US cards, $15/dispute ([Polar fees](https://polar.sh/docs/merchant-of-record/fees)) | Licence keys built in; developer-friendly; CAD payout unconfirmed |
| Paddle | 5% + 50¢, custom pricing under $10 ([Paddle](https://www.paddle.com/pricing)) | Most mature; acts as seller of record |
| Stripe Billing + Stripe Tax | Lowest fees | You register for and remit GST/HST/QST and foreign VAT yourself |

On a CAD $10 monthly charge the fixed fee dominates, at roughly 10–12% all-in. An annual CAD ~$96–100 plan cuts that share sharply. Comparable apps discount annual plans by 14–25% ([Obsidian](https://obsidian.md/pricing); [markdowntools](https://www.markdowntools.com/directory/alternatives/appflowy)).

On tax, a Canadian-resident seller falls under normal GST/HST rules. Registration becomes mandatory above **CAD $30,000** of worldwide taxable supplies over four calendar quarters ([CRA](https://www.canada.ca/digital-measures)). With a merchant of record, the MoR collects consumer tax, and your sale to a foreign MoR is probably zero-rated. No CRA ruling confirms this, so check it with a CPA.

A pricing ladder that matches the market:

| Plan | Price | What it includes |
|---|---|---|
| Free | $0 | Everything local, bring-your-own model, build from source |
| **Hermione** | **CAD $10/mo or $96/yr** | E2EE sync relay, signed auto-updating builds, hosted fine-tuned models |
| AI + Web | Add-on or ~CAD $12/mo, metered with a spend cap | Hosted search proxy, which has a real per-query cost |

Add 40% off for students and nonprofits, copying Obsidian. Lock in the first annual subscribers as founders rather than selling lifetime deals: sync and search have ongoing costs.

On the paywall itself, RevenueCat data shows hard paywalls convert better early (10.7% vs 2.1% by day 35), but one-year retention is about the same (27% vs 28%) ([RevenueCat SOSA 2026](https://www.revenuecat.com/state-of-subscription-apps-2026/)). That supports a generous free core. Start the 14-day trial when the user turns on sync, not at install.

## A 2–4B Apache model, fine-tuned on the Air, runs on every device

**Model choice is mostly settled, and the working tree is already right.** Qwen2.5-3B carries the non-commercial `qwen-research` licence ([HF card](https://huggingface.co/Qwen/Qwen2.5-3B)). Qwen3.5-2B/4B (February 2026) and Gemma 4 E2B/E4B (April 2026) are Apache-2.0 ([Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B); [Gemma 4](https://blog.google/innovation-and-ai/technology/developers-tools/gemma-4/)). The uncommitted `ml/train_mlx.py` presets use Qwen3.5-2B (8 GB Air) and Qwen3-4B-Instruct-2507 (16 GB) and note why 3B is excluded. Two files still point at the research-only model and should change before anything ships: `ml/README.md` still says `--model unsloth/Qwen2.5-3B-Instruct`, and the `ml/export_gguf.sh` example still uses `qwen3b`. Small models are weak at knowing when **not** to call a tool. One October 2026 paper found Qwen3-1.7B's irrelevance detection fell from 81.2 to 35.4 after fine-tuning ([arXiv 2610.35981](https://arxiv.org/pdf/2610.35981)). The synthetic dataset therefore needs many "no tool needed" examples, and Hermione's own `eval.py` set, not BFCL rank, should decide releases.

**Fine-tuning on a MacBook Air is realistic for 2–4B models.** MLX-LM does QLoRA automatically when given a quantised base. It accepts a native `tools` data format that matches Hermione's tool-call data, and supports `--grad-checkpoint`, smaller `--num-layers` and `--mask-prompt` ([mlx-lm LORA.md](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/LORA.md)). The only official speed figure is about 250 tokens/s for Mistral-7B on an M1 Max. Nobody has published Air throughput or thermal curves. A plausible order of magnitude, untested, is under an hour for a 2B run of 1,000 steps and several hours for 4B, before throttling on the fanless Air. Use `--save-every` and resume. On a 16 GB Air, LoRA on a 4-bit Qwen3-4B uses about 5–6 GB ([TDS](https://towardsdatascience.com/local-llm-fine-tuning-on-mac-m1-16gb-f59f4f598be7)). Two practical notes:

- `mlx_lm.fuse --export-gguf` only supports Llama/Mistral-style models. The kit's path of fusing with `--dequantize`, then running llama.cpp's `convert_hf_to_gguf.py` and `llama-quantize`, is the correct route for Qwen.
- Check that the chat template inside the GGUF still carries the tool-call format, so `llama-server --jinja` keeps working ([llama.cpp function calling](https://github.com/ggml-org/llama.cpp/blob/master/docs/function-calling.md)).

RunPod remains the better choice for hyperparameter sweeps.

**Runtimes differ by platform.**

| Platform | Runtime | Why |
|---|---|---|
| Mac | llama.cpp `llama-server --jinja` | Hermione already talks OpenAI-compatible APIs; Qwen templates are native. Avoid aggressive KV-cache quantisation, which degrades tool calling. |
| iPhone / iPad | mlx-swift | Fastest in a June 2026 test: about **61 tok/s** for Qwen3.5-2B 4-bit on an iPhone 17 Pro, vs 39 for llama.cpp, at ~1.3 GB peak memory ([dev.to benchmark](https://dev.to/john-rocky/on-device-llm-on-iphone-which-runtime-is-fastest-mlx-vs-llamacpp-vs-litert-lm-vs-coreml-1b42)) |
| Android (later) | LiteRT-LM with Gemma 4 | 55 tok/s at 641 MB in the same test |

Apple's Foundation Models framework is a free, zero-download tier on Apple Intelligence devices. Its guided generation gives constrained, valid tool calls. In OS 27 it accepts third-party models through a `LanguageModel` protocol, and Small Business Program apps get Apple's Private Cloud Compute model at no cost ([WWDC26 iOS guide](https://developer.apple.com/wwdc26/guides/ios/)). Don't train a custom Apple adapter. Each adapter is tied to one system-model version, needs a 32 GB Mac and an entitlement, and the 26.0 toolkit doesn't work on OS 27 ([Apple adapters](https://developer.apple.com/apple-intelligence/foundation-models-adapter)). The better bet is to plug Hermione's own model into the `LanguageModel` protocol, which WWDC26 session 339 covers. Serve weights on demand from a signed, versioned manifest that lists size, SHA-256 and minimum app version. Also publish them on Hugging Face, since Apache weights can be mirrored anyway; the paid value is the integrated, updated experience.

**"AI + Web" cannot be fully private, so be honest about what leaves the device.** Add two app-executed tools, `web_search(query)` and `fetch_url(url)`. The model writes a short query, the user sees it ("Search the web for: …?"), and only that query plus the user's IP reaches the search API. Never send issues, pages or prompts. Fetched pages are summarised locally with citations. Brave costs about $5 per 1,000 queries with roughly $5 of monthly credit ([Implicator](https://www.implicator.ai/brave-drops-free-search-api-tier-puts-all-developers-on-metered-billing.md)). Kagi lists $12 per 1,000 searches and $4 per 1,000 extracted pages ([Kagi](https://kagi.com/api/pricing)). A key shipped inside the app can be extracted, so either let users bring their own key or route through a no-log Hermione proxy, which is also the paid "+ Web" service. A fine-tune for "+ Web" mostly means adding training data for those two tools. Brave's terms on storing results for AI use were not checked and should be before launch.

## Trust beats features: triage, capture and undoable AI come next

Linear's reputation for speed comes from local-first reads and optimistic writes ([Linear offline](https://linear.app/docs/offline-mode); [reverse-engineering](https://github.com/wzhudev/reverse-linear-sync-engine)). Hermione already has that, so sync must never block the UI. Three patterns stand out as missing:

1. **A triage inbox.** Linear routes incoming work with rules ([changelog](https://linear.app/changelog/2025-06-05-asks-fields-and-triage-routing)), auto-applies AI triage with a suggestions header and hover reasoning ([changelog](https://linear.app/changelog/2025-09-19-auto-apply-triage-suggestions)), and added a Priority inbox in September 2026 ([changelog](https://linear.app/changelog/2026-09-03-priority-inbox)). Hermione needs an Inbox state with keyboard accept/assign/snooze/decline actions. Quick capture, the share sheet and the assistant should all land there.
2. **Global quick capture with natural-language parsing.** Things' Quick Entry panel autofills context from the frontmost app ([Things](https://apps.apple.com/app/id904237743)). Parse text like "Fix login !high #auth next fri" into inline tokens before saving. Todoist's Ramble turns voice into reviewable tasks and limits free users to 10 sessions a month ([Todoist](https://www.todoist.com/help/articles/dictate-to-add-tasks-with-ramble-P1Raq7vVF)), a clean precedent for making voice/AI capture a paid feature.
3. **A trustworthy Cmd-J assistant.** Hermione's shortcut is the same as Linear Agent's ([changelog](https://linear.app/changelog/2026-03-24-introducing-linear-agent)), so compete on trust:
   - Show a plan card ("Move 4 issues to Sprint 12…") with Apply / Edit / Cancel before any multi-step or destructive action.
   - Use risk tiers: reads and drafts run freely; bulk edits and deletes need confirmation, with an "always allow" option like Raycast's. Raycast changed its default to Auto in 2026, which suggests per-call prompts annoy users ([Raycast v2.3](https://raycast.com/changelog/macos/2-3)).
   - Give every AI change its own undo, tagged "by Assistant" in the history (Microsoft's HAX guidance, [G9-C](https://www.microsoft.com/en-us/haxtoolkit/pattern/g9-c-undo-automated-actions/)). Unreliable agent undo is the complaint that recurs most in user forums ([Bubble forum](https://forum.bubble.io/t/can-we-actually-trust-the-ai-agent/387069)).
   - Mark AI-set fields and explain why on hover, rather than showing confidence percentages.
   - Stream the text, but show the plan only once it is complete and valid.

On mobile, App Intents is the single hook in iOS/iPadOS 26 for Siri, Spotlight, Shortcuts, interactive widgets, Control Center and the Action Button. iPadOS 26 also adds a real menu bar and per-document windows ([Apple](https://developer.apple.com/ipados/whats-new/)). Map the Mac shortcut set onto the iPad menu bar and add a share extension that creates triage items.

Sync UX should follow the same conventions as the sync design:

- one quiet status glyph (synced / syncing / offline with N pending / error), with banners only when the user must act;
- a recovery kit saved at setup;
- a devices list with Revoke, which rotates keys;
- a side-by-side diff only when a wiki merge can't be automatic ([VaultBridge](https://community.obsidian.md/plugins/vaultbridge)).

Two accessibility points need deliberate design:

- **Glass styling.** Hermione's glassy look is in Liquid Glass territory, where beta screens measured contrast as low as 1.5:1 ([Infinum](https://infinum.com/blog/apples-ios-26-liquid-glass-sleek-shiny-and-questionably-accessible/)). Keep glass on chrome (sidebar, toolbar, palettes), give content opaque surfaces at 4.5:1 or better, and respect the reduced-transparency, contrast and motion preferences.
- **WCAG 2.2.** Kanban needs a non-drag "Move to…" path (2.5.7), 24×24 px targets (2.5.8), and a Cmd-J panel that never hides the focused row (2.4.11) ([W3C](https://w3.org/WAI/standards-guidelines/wcag/new-in-22/)).

## Conclusion

Hermione's choices are tightly linked. Moving the data layer into Rust is what makes iOS possible. The blind relay is what makes the subscription honest: users pay for a service you run, not for code they could delete. And IAP-plus-web entitlements are what make that subscription legal on Canadian iPhones. A sensible sequence for one or two people:

| Months | Work | Outcome |
|---|---|---|
| 1–2 | Remove the Node sidecar; model refactor and importer | Ship desktop 0.3 on the new core with triage and quick capture |
| 3–4 | CRDT, E2EE, relay | Mac-to-Mac sync beta, sold on the web through an MoR |
| 5–7 | iPad, then iPhone, with StoreKit and on-demand MLX models | First paid mobile release |

The open risks are external and worth tracking each quarter: the US link-out commission on remand, Google's Canadian fee date, Apple's stance on model weights under 2.5.2, and when Automerge's Keyhive leaves alpha. Once it does, Hermione can swap its hand-rolled encrypted log for Automerge's native group encryption without changing the user-facing key model. Several figures here are judgement or come from aggregator sites and were not re-verified: all effort estimates, MacBook Air training times, relay hosting prices, the Canadian Play fee, and competitor prices. Check them before quoting any of them externally.
