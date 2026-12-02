# Product

<!-- impeccable:product-schema 1 -->

## Platform

desktop (macOS Tauri 2 app) and web (Vite / IndexedDB)

## Users

One person, on their own Mac, tracking a project the way a small team tracks it in Jira and writes it up in Confluence. The sample workspace includes several people so the board, assignees, sprints, and comments are real to use. The desktop window and the browser dev build run the same interface.

## Product Purpose

Hermione is a local-first workspace for issues, a kanban board, a backlog, sprints, roadmaps, reports, goals, and a handbook of pages, paired with an offline assistant and local 2B tool-calling model. Everything lives in a folder you own on your Mac.

## Positioning

The workflows are the familiar ones. The code is original, Apache-2.0, and not affiliated with Atlassian. Jira and Confluence name the category of behavior being rebuilt; they are not a claim of compatibility or endorsement.

## Operating Context

The person runs the macOS desktop app (or `pnpm dev` in a browser tab) and works in local workspaces stored in `~/Library/Application Support/com.ansarbuilds.hermione` (or IndexedDB in the browser). **Settings → Your data → Reset the sample** starts over.

## Capabilities and Constraints

Shipped today: board with workflow rules and WIP limits, ranked backlog, single-key triage, sprints with burndown and velocity, roadmap with epic dependencies, releases, quarterly goals, portfolio view, Markdown + Visual wiki editor with native SVG Mermaid diagrams and live issue lists, 56-tool offline/local-model assistant, local MCP bridge for coding agents, macOS Spotlight indexing, Jira/Linear/Trello/GitHub import, and Markdown/CSV/JSON/PDF export.

Not yet switched on in UI: multi-device Automerge sync (`crates/hermione-sync` and `crates/hermione-relay` are built and tested in Rust, awaiting Pro rollout).

Terminology stays the product's: issue, board, backlog, sprint, page, handbook. Do not rename these to Atlassian trademarks in the interface.

## Brand Commitments

Name: Hermione. Voice: plain, specific, no affiliation claim.

Visual commitment (`DESIGN.md`): familiar workspace shapes (board columns, issue plus Details panel, page tree plus document) with a calm, Mac-native finish — warm stone ground, black ink, one accent colour, six dual-mode themes (Stone, Paper, Graphite, Harbour, Clay, Terminal), optional custom background picture with frosted glass surfaces, contrast-checked palettes, and physical motion. No gradients, orbs, glows, film grain, or tracked capitals.

## Product Principles

- Familiar work comes first. A person who knows Jira and Confluence should find the board, the issue, and the page without learning a new shape.
- The file on the machine is the product. Nothing in the interface should imply a cloud account or a hosted space.
- Original software, named category. Match the craft of those tools without borrowing their marks or claiming to be them.
- Sample data stays honest. The people, issues, and pages already in the workspace are fixtures.
