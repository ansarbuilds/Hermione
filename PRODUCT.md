# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person, on their own computer, tracking a project the way a small team tracks it in Jira and writes it up in Confluence. The sample workspace includes several people so the board, assignees, and comments are real to use. The desktop window and the browser are the same product.

## Product Purpose

Hermione is a personal workspace for issues, a kanban board, a backlog, sprints, and a handbook of pages. Success is being able to create and edit that work, move a card, and still find it after a reload, with the file living on the machine.

## Positioning

The workflows are the familiar ones. The code is original, Apache-2.0, and not affiliated with Atlassian. Jira and Confluence name the category of behavior being rebuilt. They are not a claim of compatibility or endorsement.

## Operating Context

The person runs the desktop app (or `pnpm dev`, the same interface in a browser tab) and works in one local workspace. Issues, board moves, and pages save to a file in the app's data folder (the browser version keeps them in the browser). **Settings → Your data → Reset the sample** starts over. Postgres schema exists in the repo and is not what the app uses today.

## Capabilities and Constraints

Working today: sample workspace at `/w/hermione` with a board, backlog, issue list, issue pages, and a page tree. Create and edit issues and pages. Move cards. Page version history. Local save only.

Still out of scope: permission enforcement on writes (one person per workspace today), sync between devices (built in `crates/hermione-sync`, not switched on), and the unused database package.

Terminology stays the product's: issue, board, backlog, sprint, page, handbook. Do not rename these to Atlassian trademarks in the interface.

## Brand Commitments

Name: Hermione. Voice: plain, specific, no affiliation claim.

Visual commitment, from the person building it: the layouts stay the familiar Jira and Confluence shapes (board columns, issue plus Details panel, page tree plus document), but the finish is premium and original: an ambient gradient backdrop with film grain, glass sidebar and panels, gradient brand mark, a custom icon set with colored issue-type glyphs and priority arrows, gradient avatars, and purposeful motion (staggered entrances, card lift and settle, progress fills). Light and dark themes are both first-class. The home page carries the same system.

## Evidence on Hand

Sample workspace content in the domain fixtures, rendered at `/w/hermione`. No testimonials, customers, or pricing. Do not invent any.

## Product Principles

- Familiar work comes first. A person who knows Jira and Confluence should find the board, the issue, and the page without learning a new shape.
- The file on the machine is the product. Nothing in the interface should imply a cloud account or a hosted space.
- Original software, named category. Match the craft of those tools without borrowing their marks or claiming to be them.
- Sample data stays honest. The people, issues, and pages already in the workspace are the content.
