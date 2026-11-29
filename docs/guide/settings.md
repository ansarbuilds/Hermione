---
title: Settings
description: Appearance, language, the project, workflow rules, automations, people, labels, custom fields, recurring issues and privacy.
---

# Settings

**G** then **,**. Settings are in three groups: **Account** (you, your plan, the
assistant, the keyboard), **Project** (this project's setup) and **This Mac**
(your data, sync, privacy, about).

![Settings](../screenshots/full/settings-light.webp)

## Appearance

**Settings → Appearance**, or the sun/moon button at the bottom of the sidebar
to flip between light and dark.

![Appearance](../screenshots/full/settings-appearance-light.webp)

**Themes.** Stone (warm stone, ink and cobalt), Paper (cream and amber, a book
face for headings), Graphite (black and white), Harbour (cool greys and sea
blue), Clay (sand and terracotta) and Terminal (monospace everywhere). Each has
a light and a dark side, and each is checked so text stays readable on both.

| Setting | Choices |
| --- | --- |
| Mode | Auto (follows macOS), Light or Dark |
| Colour | The theme's own, Cobalt, Sea, Ember, Rose, Amber, Plum, Graphite, or any colour you pick; it's adjusted if it would be hard to read |
| Type | The theme's, System, Grotesk, Plex, Serif or Mono |
| Corners | The theme's, Tight, Soft or Round |
| Text size | Small, Normal, Large, Larger |
| Density | Comfortable or Compact |
| Motion | Auto (follows macOS **Reduce motion**), Full or Reduced |
| Contrast | Normal, High (solid surfaces, every text colour at 7:1), or follow macOS **Increase contrast** |
| Language | English or Français (Canada); follows macOS by default |

**Your own picture.** **Choose…** under *Picture* puts any image behind the
app. It's shrunk to fit and kept on this Mac only. The sidebar, menus, the
palette and the board's columns turn to frosted glass over it; **Dim** and
**Blur** tune how much shows through. High contrast hides the picture.

![The board over a picture](../screenshots/full/picture-light.webp)

**Your own themes.** **Save as my theme** keeps the current mix (theme, colour,
type and corners) as a new card in the gallery. **Share as a file** saves it as
a `.hermione-theme.json` anyone can add with **Add a theme file**. A file whose
text would be too faint to read is refused, with the reason.

## Project

Name, description, icon and colour. The **key** prefixes every issue and can only
change while the project has no issues. **Archive project** hides it from the
switcher; **Restore** brings it back.

## Workflow

The statuses that become board columns, in order. Each belongs to a category,
*To do*, *In progress* or *Done*, which decides what counts as started and
finished in progress bars and reports. Rename, reorder, add or remove them;
removing one asks where its issues should go.

![Workflow](../screenshots/full/settings-workflow-light.webp)

### Rules

Click **Rules** on a status to decide:

- **Which statuses an issue can come from.** For example, *Done* only from *In
  review*.
- **What it needs before it moves in:** an assignee, points, a due date, a
  description or a time estimate.

A move that breaks a rule is refused with the reason, on the board, in lists and
from the assistant alike.

## Automations

Rules that do the busywork. Each has a **when** and a **then**:

| When | Then |
| --- | --- |
| An issue is created | Set its priority |
| An issue moves into a status | Assign it to someone |
| | Add a label |
| | Move it to a status |
| | Add it to the current sprint |
| | Close its child issues |

For example: *when an issue moves into Done, close its child issues*, or *when a
bug is created, add it to the current sprint*. Rules don't set each other off, and
a rule that can't apply to an issue is skipped without blocking the change.

![Automations](../screenshots/full/settings-automations-light.webp)

## People

Everyone who can be assigned work or mentioned: a name, a handle for
@mentions, and an email if you like. Hermione runs on your Mac, so these are
names, not accounts.

## Labels and custom fields

Labels have colours that show on cards; renaming one changes it on every issue.
**Custom fields** add text, number, choice or date fields to every issue's
Details panel.

## Recurring issues

Chores that come back: give a summary, how often (every day, every weekday,
every week, every two weeks or every month), the first day and an assignee. Each is created on its day, the next time the
project is open, due that day.

## Assistant

Which engine answers **⌘J**: the built-in one only, Hermione AI (Pro), or your own
model server. Also the web settings for Hermione AI + Web, and **Recent
actions**, a log of what the assistant did. See [The assistant](assistant.md)
and [Hermione AI models](models.md).

![Settings → Assistant](../screenshots/full/settings-assistant-light.webp)

## Privacy

Everything that can ever leave this Mac, listed in full: when, where to, and
what's sent. Your projects, issues and pages never leave. The assistant never
does either, with the built-in engine or Hermione AI. Web answers send only the
search words; update checks send only the version, and only when you ask. Here
too: the **Show in Spotlight** switch. Hermione has no account, no analytics and
no tracking. See [Privacy and
security](privacy-and-security.md).

![Settings → Privacy](../screenshots/full/settings-privacy-light.webp)

## About

The version, the data folder, the bundled llama.cpp runtime, and **Copy
diagnostics**: a short report for bug reports with versions and counts, and none
of your project text.
