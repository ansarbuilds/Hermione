# Privacy policy

_Last updated: December 1, 2026_

Hermione is a project tracker that keeps your work on your own devices. There
is no Hermione account, no analytics, no advertising and no tracking.

## What stays on your device

Your projects, issues, sprints, pages, comments, attachments, settings and
undo history are stored in a data folder on your Mac (shown in Settings →
About). We never receive them. Deleting that folder removes them.

Unless you turn it off in Settings → Privacy, issue and page titles and the
start of their text are added to the Spotlight index on your Mac, so macOS
search finds them. That index stays on the Mac.

The assistant runs on your Mac, using the built-in engine or Hermione AI. If you
connect a local AI app (such as Claude Code, Antigravity or Cursor) through
Hermione's MCP bridge, it talks to Hermione over a user-private Unix socket in
your data folder (`bridge.sock`, mode `0600`), not over the network.

## What leaves your device, and only when you choose

| What | When | Where it goes | What is sent |
|---|---|---|---|
| Web answers (Pro) | When you turn them on and ask something that needs the web | Your SearXNG server or Brave Search, then the pages it opens | The search words and page addresses. Never project data |
| Model downloads (Pro) | When you click Download, plus a daily check for new models | GitHub and Hugging Face | An ordinary file download |
| Update check | When you choose Check for Updates | GitHub | The app version |
| Sync between your devices | Only if you turn it on (when available) | Your other devices over Wi-Fi, and the relay you choose (ours or your own) | Your changes and attachments, end-to-end encrypted. The relay cannot read them; it sees their size, timing and which devices take part |
| Your own model server | If you set one up | The address you choose | Your request and the project context it needs |
| Diagnostics | Only when you copy them and paste them somewhere | Wherever you paste them | Version, system, counts and the error log. No project text |

Those services handle the requests under their own privacy policies.

## Licences and payments

A Pro licence is an Ed25519-signed file checked offline on your device, with no
call to a licence server. Online Pro checkout is not yet open; before paid
checkout launches, this policy will be updated to name and link the merchant of
record that processes payment details and billing emails.

## Support and reports

If you open a [GitHub issue](https://github.com/ansarbuilds/Hermione/issues) or
a [private security advisory](https://github.com/ansarbuilds/Hermione/security/advisories/new),
we receive only what you submit. Diagnostics are included only if you paste them
in.

## Children

Hermione is not directed at children under 13.

## Your rights

Your workspace data lives on your device, so you can read, export (JSON, CSV,
Markdown) or delete it yourself at any time. If you need to request access to,
correction of, or deletion of any support or licence record held by the
project, open a request on [GitHub Issues](https://github.com/ansarbuilds/Hermione/issues)
(or via [Private Vulnerability Reporting](https://github.com/ansarbuilds/Hermione/security/advisories/new)
for private details), subject to applicable tax-law retention once paid checkout
is active. Residents of Canada have rights under PIPEDA and provincial law,
including Québec's Law 25.

## Changes

If this policy changes, the updated version will be published in the
[repository](https://github.com/ansarbuilds/Hermione/blob/main/docs/privacy.md)
and on the website, with the date above updated.
