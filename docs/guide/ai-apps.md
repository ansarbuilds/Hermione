---
title: Use Hermione from AI apps
description: Let Claude Code, Delta, Antigravity, Cursor and other MCP apps look things up and make changes in Hermione, with their own model.
---

# Use Hermione from AI apps

Coding agents and chat apps that speak MCP (the Model Context Protocol) can
use Hermione directly: "make a bug for the crash I just fixed and put it in
this sprint", "what's left in the sprint?", "move everything I finished
today to Done". Claude Code, Delta, Antigravity, Cursor and Claude Desktop
all work.

The app's own model does the thinking, on the plan you already pay for.
Hermione doesn't call any paid API and doesn't need a key. Everything
stays on your Mac: the AI app talks to Hermione through a private file in
Hermione's data folder, not over the network.

## Set it up

You need the Hermione desktop app and Node 18 or later (`node -v` in
Terminal). **Settings → Assistant → Use Hermione from AI apps** shows the
lines below with Copy buttons.

**Claude Code** (and Delta, which runs Claude Code):

```sh
claude mcp add --scope user hermione -- node "/Applications/Hermione.app/Contents/Resources/mcp/hermione-mcp.mjs"
```

**Antigravity, Cursor, Claude Desktop and others:** add this to the app's
MCP settings (Antigravity keeps them in `~/.gemini/config/mcp_config.json`;
add `hermione` next to any servers already there):

```json
{
  "mcpServers": {
    "hermione": {
      "command": "node",
      "args": ["/Applications/Hermione.app/Contents/Resources/mcp/hermione-mcp.mjs"]
    }
  }
}
```

If the app can't find `node`, put its full path from `which node` in
`command` (apps opened from the Dock don't always see your Terminal's
`PATH`).

## What it can do

- **Every assistant tool, by name.** Find and summarise issues, create and
  edit them, comment, plan and run sprints, releases, goals, pages and
  labels: the same tools the [assistant](assistant.md) uses, with the same
  rules, except the ones that move Hermione's window around.
- **`hermione_ask`** hands a request to Hermione's own assistant in plain
  words, and it answers with the built-in engine or your Hermione AI model.
- **`hermione_projects`** lists your projects. Every tool takes an optional
  `project` (a name, key like `HER`, or slug); without one it uses the
  project you opened last.

## Safe by default

- Changes show in Hermione's window at once, and each one is a step in
  **Undo**, labelled with the app that made it ("Claude Code: HER-4: move
  to Done").
- Deleting, archiving, clearing and completing a sprint wait for your OK,
  as they do in the assistant: the AI app has to ask you and call again.
  Deleted things go to the Trash for 30 days.
- If Hermione isn't running, the first request opens it in the background.
- Only you can reach the connection (the file is readable by your user
  only), and Hermione is still the only thing that writes its data, so
  nothing can be lost to two apps saving at once.

To have commits and pushes comment on their issues from any editor, see
[Commits and pushes](git.md).
