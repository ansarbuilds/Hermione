# Hermione design

How the interface looks and moves, so new screens match the rest. Everything
here lives in `apps/web/app/globals.css` as tokens; components use the
tokens, never raw colours (the issue-type and status palettes are the
exception, because they are vocabulary).

## Direction

Familiar shapes, finished well. The board, the issue with a Details panel,
the page tree beside a document: people who know Jira and Confluence find
their way. The finish is our own: an ambient gradient behind glass surfaces,
gradient marks, generous radius, and quick, purposeful motion.

## Tokens

| Token | Role |
| --- | --- |
| `--bg`, `--bg-deep` | The page behind everything |
| `--surface`, `--surface-strong` | Glass panels (sidebar, tables, detail panels) |
| `--card` | Opaque cards, menus, inputs |
| `--ink`, `--ink-soft`, `--ink-faint` | Text: primary, secondary, labels. `--ink-faint` holds 4.5:1 on `--bg` |
| `--line`, `--line-strong` | Hairlines and control borders |
| `--lane`, `--chip`, `--hover` | Board lanes, pills, hover washes |
| `--accent`, `--accent-2` | The colour and its gradient partner |
| `--accent-text`, `--accent-soft`, `--accent-glow` | Accent for text, washes, glows |
| `--todo`, `--progress`, `--review`, `--done` | Status colours |
| `--p-high`, `--p-medium`, `--p-low` | Priority colours |
| `--chart-1`, `--chart-2` | Chart series; validated for colour blindness in both themes |

Dark mode redefines the same tokens under `html[data-theme="dark"]`. Accent
themes (`data-accent`) and a custom colour override only the accent family.
Density (`data-density="compact"`) tightens padding and type.

## Type

Inter for the interface, Instrument Serif italic for one accent phrase on the
home page, IBM Plex Mono for keys and code. Headings use tight tracking
(-0.02 to -0.045em). Uppercase labels are 11px, 650 weight, 0.07em tracking.

## Shape and depth

Radius: 6, 8, 12, 16, 22px (`--r-xs` … `--r-xl`). Cards get a 1px line plus a
soft shadow; hover lifts 2–3px and deepens the shadow with a hint of accent.
Only one thing on a screen should look like a primary button.

## Motion

- Easing `--ease` (expo out) for most things, `--spring` for small pops.
- Pages rise in (0.55s); cards and rows stagger by 50–60ms using `--i`.
- Page changes crossfade with React view transitions; an issue title morphs
  from the list into the issue page.
- Drag: the card tilts; on drop it settles with a spring; Done gets a burst.
- Everything respects `prefers-reduced-motion`.

## Components to reuse

`Select` (styled listbox), `MarkdownEditor`, `Avatar`, `Icon`, `TypeIcon`,
`PriorityIcon`, `toast()`, `useAction()` (server action + refresh + toast),
`EmptyArt` (empty-state drawings), `BurndownChart`, `VelocityChart`,
`BreakdownBar`.

## Writing

Plain and specific. Buttons say what happens ("Complete sprint"). Errors say
what went wrong and what to do. No "Oops".
