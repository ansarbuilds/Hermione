# Hermione design

How the interface looks and moves, so new screens match the rest.

Three files hold it:

- Colours, type and corners come from `apps/web/lib/themes.ts`.
- `apps/web/components/appearance.tsx` applies them.
- `apps/web/app/globals.css` uses them as tokens.

Components use the tokens, never raw colours. The exceptions are issue-type, status and priority colours, which are part of the product's vocabulary.

## Direction

The shapes are familiar and the finish is careful. Someone who knows Jira and Confluence will find their way: the board, an issue with a Details panel, and the page tree beside a document. The finish follows a Mac app: a warm stone ground, black ink, one cobalt accent, and glass only where something really floats.

The look is calm, with depth. Surfaces have thickness and answer the pointer (see Depth below). There are still no decorative gradients, orbs, film grain or tracked capitals.

## Themes

A theme is a `ThemePreset` with two `Palette`s, one for light and one for dark. Each palette has seven colours: ground, surface, ink, ink2, ink3, accent and danger. `themeVariables()` turns a palette into every CSS variable the stylesheet reads, and it checks contrast as it goes:

- Text colours are nudged until they read at 4.5:1 on the ground.
- Secondary text is nudged to 7:1.
- `--on-accent` is set to white or near-black, whichever reads better on the accent.
- High contrast pushes every text colour to 7:1, including against chips and hover washes. It also makes glass solid and turns the picture off.

The presets are Stone (the default), Paper, Graphite, Harbour, Clay and Terminal.

On top of a preset, people can pick:

- **Mode:** Auto, Light or Dark.
- **Colour:** the theme's own, one of seven, or any colour.
- **Type:** grotesk, system, Plex, serif or mono.
- **Corners:** tight, soft or round.
- **A picture of their own:** scaled to a JPEG under 1.8 MB and kept on this Mac. While a picture is set, frame surfaces turn to glass, and dim and blur sliders appear.
- **Reading and motion:** text size, density, motion, contrast and language.

A combination can be saved as "my theme" and shared as a `.hermione-theme.json` file. `readThemeFile()` validates an incoming file and refuses any side whose text would be unreadable.

The boot script (`apps/web/lib/boot-script.ts`) re-applies the saved variables and picture before first paint, so nothing flashes.

To add a preset, add it to `presets` in `themes.ts`. `apps/web/tests/themes.test.ts` checks every preset on both sides, so a weak palette fails the build.

## Tokens

| Token | Role |
| --- | --- |
| `--bg`, `--bg-deep` | The page behind everything |
| `--surface`, `--surface-strong` | Frame surfaces (sidebar, toolbars, tables) |
| `--card` | Cards, inputs, grouped lists |
| `--glass`, `--glass-line` | Floating layers: menus, palette, the Ask sheet |
| `--ink`, `--ink-soft`, `--ink-faint` | Text: primary, secondary, labels |
| `--line`, `--line-strong` | Hairlines and control borders |
| `--lane`, `--chip`, `--hover` | Pills and hover washes |
| `--accent`, `--accent-text`, `--accent-soft`, `--on-accent` | The one accent: fill, as text, as a wash, text on it |
| `--todo`, `--progress`, `--review`, `--done` | Status |
| `--p-high`, `--p-medium`, `--p-low` | Priority |
| `--r-xs` … `--r-xl` | Corners, set by the theme or the Corners choice |
| `--font-sans`, `--font-display` | Body face, heading face |

`--accent-2`, `--accent-glow` and `--orb-*` still exist so that old rules resolve, but they no longer add a second colour or a glow. Don't use them.

## Type

- Headings use Space Grotesk by default, through `--font-display`.
- The interface uses the system face (SF on a Mac), through `--font-sans`.
- Keys and code use IBM Plex Mono.
- A theme can change either face.
- Labels, captions and table heads are in sentence case, a step smaller and untracked. Never use tracked capitals.

## Shape and depth

- Corners come from the theme: tight is 4–14px, soft 6–20px and round 8–26px.
- Cards get a hairline and a small shadow.
- Board columns are open lanes, not boxes. Over a picture they turn to glass so they stay legible.
- Settings use grouped lists, as in System Settings: one card with hairlines between rows, a quiet title above and a footnote below.
- One primary button per screen. One accent per view.

## Motion

The tokens below come from the portfolio's motion system and are defined in `:root`:

| Token | Value |
| --- | --- |
| `--dur-instant` | 120 ms |
| `--dur-fast` | 200 ms |
| `--dur-base` | 350 ms |
| `--dur-slow` | 550 ms |
| `--dur-scene` | 800 ms |
| `--ease-out` | `cubic-bezier(.16,1,.3,1)`, for entering |
| `--ease-standard` | For state changes |
| `--ease-exit` | For leaving |
| `--spring`, `--spring-soft` | `linear()` springs, for things under the hand |
| `--stagger-tight`, `--stagger-base` | 40 ms, 70 ms |

Rules:

- **One primary motion per view.** Choreography follows reading order.
- **Things travel.** The sidebar highlight slides to the current page. Menus grow out of the pointer. The palette drops from above. The Ask sheet rises from its pill. Items inside each of them stagger in.
- **Springs are for the hand.** Cards lift 2px on hover and press to 98.5%. Switch knobs, swatches and theme cards spring.
- **Animate transform and opacity only.** Never animate `transition: all`, width or height.
- **The whole app changes at once.** `data-switching` turns transitions off for two frames during a theme switch.
- **Motion can be turned off.** The Motion setting has Auto, Full and Reduced. Auto follows macOS's Reduce motion. Reduced stops all movement, and an e2e test checks that.

## Depth

Cards, epic cards, the backlog and the issue table form a depth layer (`components/depth.tsx` and the "depth layer" section at the end of `globals.css`).

- **Lean.** Board cards and closed epic cards tilt up to 5° toward the pointer, in perspective. Under the hand the lean follows quickly; on release it springs back.
- **Parallax.** While a card leans, its text sits 10–26px above the card plane, so it reads as a raised object.
- **Light.** A soft light in the accent colour (7% in light, 12% in dark) follows the pointer across a surface, and the surface's edge catches it.
- **Material.** Surfaces have a 1px top highlight (`--hi`) and layered shadows (`--shadow-depth` at rest, `--shadow-float` when lifted). The primary button has a slight top-lit fill and a gleam that crosses it on hover.
- **Ambient light.** A faint accent light from above drifts slowly behind the page, over a masked dot grid. It is turned off for a picture and for high contrast.
- **Morph.** Opening, closing or filtering epics runs as a React view transition, so cards glide to their new places.
- **Alive, not busy.** Only in-progress dots pulse. The epic meter gleams once on arrival and while hovered.

The depth layer is off for touch, while dragging, and when motion is reduced. High contrast keeps solid surfaces without light.

## Checking for slop

Run the `avoid-ai-design` scanner over `apps/web` before a visual change lands. P0 must be zero.

The remaining hits are deliberate, and each one is marked with an `avoid-ai-design-ignore` comment explaining why:

- glass on floating layers
- emoji in reaction and icon pickers
- blockquote rules

## Components to reuse

- `Select` (styled listbox)
- `MarkdownEditor`
- `Avatar`
- `Icon`, `TypeIcon`, `PriorityIcon`
- `toast()`
- `useAction()` (server action, refresh and toast)
- `EmptyArt`
- `BurndownChart`, `VelocityChart`, `BreakdownBar`
- `ThemeCard` and `Choices` (segmented control) from `appearance.tsx`
- `.group` / `.row` grouped lists
- `.switch` for on/off

## Writing

Plain and specific. Buttons say what happens ("Complete sprint"). Errors say what went wrong and what to do. Never write "Oops".

Write metadata as a sentence ("Nov 17 – Nov 28, 5 of 31 points done"), not as a string of fragments joined by "·".
