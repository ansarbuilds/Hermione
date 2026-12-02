# Hermione Pro

Hermione is open source (Apache-2.0) and free. **Hermione Pro** is how the
project pays for itself: CA$10 a month or CA$100 a year.

## What's free and what's Pro

| Free, forever | Pro |
| --- | --- |
| Every feature in the app: board, backlog, sprints, roadmap, releases, pages, reports | **Hermione AI**: Hermione's own model, trained to run the app, downloaded once, runs on your Mac |
| The built-in assistant (⌘J) for everyday commands | **Hermione AI + Web**: also looks things up online; only the search words leave your Mac |
| Bring your own model (llama.cpp, Ollama, LM Studio) | **Sync** between Mac, iPad and iPhone, end-to-end encrypted (coming) |
| Export, backups, import, your data folder | Priority support |

**Why charge for an open-source app?** Pro pays for things that cost real money
to make and run: GPU time to train the models, hosting the model downloads, a
search relay, the sync relay, Apple's developer fee for signed builds, and the
time to build all of it. It's the same deal as Obsidian Sync or Zed Pro.

### Promises (these never change)

- **Your data is never held hostage.** If Pro ends, every project, page and
  backup stays and keeps working. Only the Pro features switch off.
- **Never paywalled:** your data, export, import, backups, the full app, using it
  offline, using your own model, and building Hermione from source.
- **Still open source.** All the code, including the Pro features, stays
  Apache-2.0. Anyone may build their own copy and turn Pro on for themselves.
  What a subscription buys is the trained models, the hosted services and the
  people behind them. (The name and logo are trademarks; forks should use their
  own.)

## How a licence works

A licence is a signed key that looks like `HERMIONE-eyJ2Ijox….Fh3k…`.

1. You buy Pro and receive a key by email.
2. **Settings → Plan → Have a licence key?** Paste it, press **Activate**.
3. Hermione checks the key's signature *on your Mac*: no account, no internet,
   nothing sent anywhere.

Each key has an end date. Monthly plans get a fresh key each month, yearly plans
each year. If a renewal is late, Pro keeps working for **14 more days**, so
travelling or a payment hiccup never locks you out.

**Example.** Ada buys the yearly plan on 1 March. Her key ends on 4 March next
year (three spare days). If her card fails, Pro keeps working until 18 March
while she sorts it out, and her projects are untouched either way.

## For the seller: running the store

### One-time setup

1. **Make the signing key** (already done once on the maintainer's Mac):
   ```bash
   node scripts/license.mjs keygen
   ```
   This writes `~/.hermione-license/private.pem` and prints the public key that
   lives in `apps/web/lib/license.ts`. **Back up `private.pem`** (a password
   manager is fine). Never commit it. If it's lost, new keys need a new public
   key and an app update; if it leaks, anyone can make keys.
2. **Pick a store that handles sales tax for you** (a "merchant of record").
   They sell to the customer, charge GST/HST/QST and foreign VAT, and pay you.
   November 2026 options for a Canadian seller:

   | Store | Fee | Licence keys built in | Notes |
   | --- | --- | --- | --- |
   | **Polar** | 5% + 50¢ (lower on paid plans) | Yes, with device limits | Built for open-source developers |
   | **Paddle** | 5% + 50¢ | No (use ours) | Long-established; handles tax filing |
   | **Stripe Managed Payments** | Stripe fees + 3.5% | No (use ours) | Canada is eligible; Checkout/Payment Links only |
   | ~~Lemon Squeezy~~ | | | Closed to new sign-ups; shuts down 31 March 2027 |

   At CA$10/month the fixed 50¢ fee takes 10–12% of each payment, so push the
   **yearly plan**. Check each store's page before signing up; fees change.
3. **Point the app at the checkout.** Build with
   `HERMIONE_CHECKOUT_URL=https://…your checkout…` so **Get Pro** opens it
   (today it opens this page).
4. **Taxes in Canada.** Once worldwide sales pass CA$30,000 in four quarters you
   must register for GST/HST. The store charges customers the tax; ask an
   accountant how your sales *to the store* are treated.

### Your own access

Running from source (`pnpm dev`) turns on every Pro feature automatically
(set `HERMIONE_FREE=1` to see the free plan). For the installed app, paste the
lifetime owner key from `~/.hermione-license/owner-key.txt` into
**Settings → Plan**. Make another with
`node scripts/license.mjs issue --owner --name "Your Name"`.

### Issuing keys

Until the store sends keys automatically, issue them by hand when an order
comes in:

```bash
node scripts/license.mjs issue --name "Ada Lovelace" --email ada@example.com --months 1
node scripts/license.mjs issue --name "Ada Lovelace" --email ada@example.com --years 1
node scripts/license.mjs verify HERMIONE-…      # check one
```

Email the key to the customer. **Next step:** a small webhook (a Cloudflare
Worker or similar) that the store calls on each payment, which signs and emails
the key automatically. The signing code is the same as `scripts/license.mjs`.

### Shipping the models

1. Train and upload to Hugging Face with `ml/runpod.sh` (see [ai-assistant.md](ai-assistant.md) and [`ml/POD.md`](../ml/POD.md)), which writes `ml/out/models.src.json`.
2. Sign the manifest offline on your Mac:
   ```bash
   node scripts/license.mjs sign-manifest ml/out/models.src.json ml/out/models.json
   ```
3. Attach `models.json` to the latest GitHub release (`gh release upload vX.Y.Z ml/out/models.json --clobber`). CI carries `models.json` forward onto new releases automatically.

**Web answers** use the customer's own search: a free self-hosted
[SearXNG](https://docs.searxng.org) or their Brave Search API key. A hosted
search relay (so Pro needs no setup) is a planned Pro service; Brave costs about
US$5 per 1,000 searches.

### iPhone and iPad (when they ship)

Apple requires in-app purchase for subscriptions in Canadian App Stores, and the
app can't mention a cheaper web price there. Subscriptions bought on the web can
still unlock the app, as long as the same subscription is also offered in-app.
Apple's small-business commission is 15%. Details in the
[research report](research/2026-11-roadmap-research.md).

## Where it lives in the code

| Part | File |
| --- | --- |
| Plans, prices, what's included | `packages/core/src/plans.ts` |
| Key format and offline check | `packages/core/src/licence.ts` & `apps/desktop/src-tauri/src/models.rs` |
| Activate / remove | `apps/app/src/shims/plan-actions.ts`, Settings → Plan (`apps/web/components/plan-settings.tsx`) |
| Model download and runtime | `apps/desktop/src-tauri/src/models.rs` |
| Web search and page reading | `packages/core/src/assistant/web.ts` |
| Issuing keys & signing manifests | `scripts/license.mjs` |
