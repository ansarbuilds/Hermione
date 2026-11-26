import { context, event as coreEvent, fieldNamer, formatMinutes, withChanges as coreWithChanges } from "@hermione/core";
import type { Activity, Issue, Workspace } from "@hermione/domain";

// The rules moved to @hermione/core. These keep older callers working while
// they move over to `commit`.
export { fieldNamer, formatMinutes };

export function withChanges(workspace: Workspace, before: Issue, after: Issue, actorId: string): Issue {
  return coreWithChanges(workspace, before, after, context(actorId));
}

export function event(actorId: string, field: string, to: string | null = null): Activity {
  return coreEvent(context(actorId), field, to);
}
