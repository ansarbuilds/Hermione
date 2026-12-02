---
title: Commits and pushes
description: Every commit and push that names an issue leaves a comment on it, from any editor or terminal. Commits that name no issue get a reminder.
---

# Commits and pushes

Put an issue key in a commit message, like `AB-12: add the login page`, and
AB-12 gets a comment when you commit and again when you push. It works from
any editor, terminal or AI app, because it runs inside git itself: Delta,
Antigravity, Claude Code, VS Code, Xcode, GitHub Desktop or Terminal.

## Turn it on

You need the Hermione desktop app and Node 18 or later. In Terminal:

```bash
node /Applications/Hermione.app/Contents/Resources/mcp/hermione-git.mjs install
```

That's once per Mac. It covers every repository, including ones you make
later, and adds `git hermione` for everything below.

If you already have global git hooks, Hermione adds a few lines to them and
leaves the rest alone. `git hermione uninstall` takes those lines out again.

## What happens

| You | Hermione |
| --- | --- |
| Commit "AB-12: add login" | AB-12 gets a comment: *Committed `a1b2c3d` on `main`: AB-12: add login* |
| Push | Each issue named in the pushed commits gets one comment listing them, with links to GitHub, GitLab or Bitbucket |
| Push "fixes AB-12" (or closes, resolves) | AB-12 also moves to Done |
| Commit naming AB-99, which doesn't exist | A notification says so. Nothing is created: add the issue in Hermione |
| Commit naming no issue, in a linked repository | A notification reminds you |

- **Never in the way:** the hooks hand the work to the background and return
  at once, so git is never slower. If Hermione is closed it opens in the
  background, and if anything goes wrong your commit or push still goes
  through.
- **Only pushes that arrive:** a push the remote refuses adds no comment.
- **Nothing lost:** if Hermione can't be reached, the commit or push waits in
  an outbox and is noted the next time you commit or push, or when you run
  `git hermione retry`. You get one notification when that starts.
- **Once each:** amending, rebasing or pushing the same commit again doesn't
  repeat a comment.
- **Undo works:** every comment and status change is an ordinary change in
  Hermione, so Undo takes it back.
- **Local:** it talks to the app on this Mac. Nothing goes to a server.

## Commands

| Command | What it does |
| --- | --- |
| `git hermione link AB` | Link this repository to a project. A commit that names no AB issue then gets a reminder |
| `git hermione ignore` | No comments or reminders for this repository |
| `git hermione unlink` | Undo `link` or `ignore` |
| `git hermione status` | Whether the hooks are on, this repository's link, whether Hermione is reachable, and anything waiting |
| `git hermione retry` | Note commits and pushes that waited while Hermione was closed |
| `git hermione uninstall` | Turn it all off |

A repository that's neither linked nor ignored still comments on any key it
names. The first time one of its commits names none, you get one note
suggesting `link` or `ignore`.

## Let your AI app write the keys

AI apps write most commit messages now, so tell them about the keys once. Add
this to `CLAUDE.md` (Claude Code, Delta), Antigravity's rules or your editor's
AI rules:

```markdown
## Hermione issues
Before starting work, find the Hermione issue it belongs to (the `hermione`
MCP server: search_issues) or ask me to add one. Start every commit message
with its key, like `AB-12: add the login page`. Write `fixes AB-12` when the
commit finishes it.
```

## When it doesn't comment

- **A repository with its own hooks folder** (Husky, Lefthook and similar set
  `core.hooksPath` in the repository) skips global hooks. `git hermione status`
  tells you. Call `node …/hermione-git.mjs post-commit` and `pre-push "$@"` from
  that tool's hooks.
- **What happened:** `~/.config/hermione/git.log` lists every comment that
  failed and every notification.
