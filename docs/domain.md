# Domain

A workspace is an organization with one project in the sample. The schema allows more projects later. The interface currently opens the first project.

## Issue

`HER-12` is `project key` + `number`. Numbers start at 1 and are unique inside a project. Rank is an integer gap (`10`, `20`, `30`) so a later ordering pass can insert between items.

Types are `epic`, `story`, `task`, `bug`, and `subtask`. Parent is one link: an epic can parent a story, and a story can parent a subtask. The sample uses that shape.

Status belongs to the project’s default workflow. Each status has a category: `todo`, `in_progress`, or `done`. “In review” is an in-progress status.

An issue also has priority, reporter, assignee, story points, an optional due date, labels, and comments.

## Sprint and board

The board shows issues in the active sprint, one column per status, ordered by rank. The backlog is every issue with no sprint. Transitions are named pairs of statuses. The board does not enforce them yet. A card can move to any column.

## Pages

A space belongs to the organization and may point at a project. Pages form a tree through `parentId`, ordered by `position`. The body is markdown. Each seed page stores version 1. Comments hang off the page.

## Permissions

`can(actor, action)` looks at the organization role first, then the project role. The matrix is in [permissions.md](permissions.md). The sample includes a viewer, Noah Berg, who can comment and cannot transition an issue. The board does not ask `can()` yet. That gap is HER-5.
