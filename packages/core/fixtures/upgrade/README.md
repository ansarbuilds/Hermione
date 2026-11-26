# Upgrade fixtures

Each folder is a Hermione data folder written by an older version's own store
code, so the tests read exactly what those versions put on disk.

| Folder | Written by | What it holds |
| --- | --- | --- |
| `v0-board-moves` | 6cd84d3, the first saving | `board-moves.json` only |
| `v1` | dd4539d over 6cd84d3 | changes on top of the sample, plus the earlier board moves |
| `v2-first` | 9785def | whole workspaces, a second workspace, an attachment, a daily backup |
| `v2-undo` | 4b738a1 | the same, plus `undo.json` with whole-workspace steps |
| `v2-0.2.0` | 094eb00 (tag v0.2.0) | the same, plus a profile and assistant settings |
| `v2-last` | d9280e8 | the same, with undo patches and a licence key (a fake one) |
| `v3` | the current code | `v2-last` after one save, with its `workspace-v2-` copy |

Tests that read them:

- `packages/core/src/upgrade.test.ts`: the library opens each one, reading
  changes nothing, the first save keeps the old file, backups restore, exports
  import, undo works.
- `apps/web/tests/upgrade-files.test.ts`: the same folders on disk through the
  file store, byte for byte.
- `crates/hermione-store/tests/upgrade_fixtures.rs`: the Rust store reads them
  and leaves them as they were.

When the format changes, keep these folders and add one written by the last
version before the change. To rebuild them all (nothing is downloaded):

```sh
sh packages/core/fixtures/make-upgrade-fixtures.sh
```
