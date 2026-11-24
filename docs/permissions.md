# Permissions

`can()` in `packages/domain` is the policy. Nothing in the interface calls it on a click yet, because clicks do not write.

| Action | Guest | Member viewer | Member contributor | Member project admin | Org owner or admin |
| --- | --- | --- | --- | --- | --- |
| workspace.manage | no | no | no | no | yes |
| project.manage, board.manage | no | no | no | yes | yes |
| issue.create, issue.edit, issue.transition | no | no | yes | yes | yes |
| page.create, page.edit, page.publish | no | no | yes | yes | yes |
| issue.comment, page.comment | no | yes | yes | yes | yes |

A guest cannot comment. A missing project role is treated as viewer. Organization owner and admin bypass the project role.

The next write path — creating an issue, editing a page, saving a column move — has to call `can()` before it inserts or updates a row.
