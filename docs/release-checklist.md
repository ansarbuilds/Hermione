# Release checklist

Before tagging a release (the release itself is in [desktop-release.md](desktop-release.md)).

## Automatic (CI runs these on every push)

- [ ] `pnpm test`: the core tests, including the restore drill (Q5) and the
      5,000-issue speed budgets (Q6).
- [ ] `pnpm e2e` and `pnpm e2e:web`: both apps, including the axe scans of
      every screen against WCAG 2.2 A and AA (Q1), reduced motion and the
      largest text (Q7), and the open and move speed budgets (Q6).
- [ ] `pnpm run licences`: every npm package and crate can ship under Apache-2.0 (Q8).
- [ ] `cargo test` in `apps/desktop/src-tauri`: the CSP, navigation and
      permission guards (Q4).

## On a Mac, by hand

- [ ] `pnpm --filter @hermione/app visual`: key screens in both themes match
      the saved images (Q2). After a deliberate design change, look at the
      differences in the report, then `visual:update` and commit the images.
- [ ] VoiceOver walk-through (Q1), with VoiceOver on (⌘F5), in the built app:
  - [ ] Home → Board: the columns and cards are read with their status and
        key; a card moves with the keyboard and the move is announced.
  - [ ] Right-click menu by keyboard (Shift+F10) on a card and on a page.
  - [ ] New issue from ⌘K and from "c"; the toast is read.
  - [ ] An issue page: fields, comments, "Linked from".
  - [ ] A page: the editor, slash menu, labels, Private.
  - [ ] Settings → Appearance: every choice is read with its state
        (Theme, Colour, Text size, Contrast, Language).
  - [ ] Français (Canada): the frame is read in French.
- [ ] macOS settings (Q7): Reduce motion, Reduce transparency, Increase
      contrast and the largest text size, each on, then a look at Home,
      Board and a page.
- [ ] Skim [security-review.md](security-review.md); repeat it for a major release.
