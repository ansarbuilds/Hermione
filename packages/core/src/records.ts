import {
  normalizeWorkspace,
  type Automation,
  type CustomField,
  type Goal,
  type PageTemplateRecord,
  type Issue,
  type LabelMeta,
  type Membership,
  type Page,
  type Recurring,
  type Release,
  type SavedView,
  type TrashItem,
  type Sprint,
  type Status,
  type User,
  type Workflow,
  type Workspace,
} from "@hermione/domain";
import { repair } from "./repair";

// Data format v3: every list is a map keyed by id.
//
// Two devices that each add an issue produce two different keys, so their
// changes merge without one overwriting the other. Order lives in the records
// themselves (rank for issues, position for pages and statuses), never in an
// array index. In memory the app keeps working with arrays (`Workspace`);
// this file converts at the edge, where data is saved or loaded.

export const dataVersion = 3;

type ById<T> = Record<string, T>;

export type WorkspaceRecord = Omit<
  Workspace,
  "workflow" | "users" | "memberships" | "sprint" | "issues" | "pages" | "sprints" | "releases" | "labels" | "customFields" | "savedViews" | "recurring" | "trash" | "goals" | "automations" | "pageTemplates"
> & {
  workflow: Omit<Workflow, "statuses"> & { statuses: ById<Status> };
  users: ById<User>;
  /** By user id. */
  memberships: ById<Membership>;
  issues: ById<Issue>;
  pages: ById<Page>;
  sprints: ById<Sprint>;
  releases: ById<Release>;
  /** By lower-case name, so "UI" and "ui" are one label. */
  labels: ById<LabelMeta>;
  customFields: ById<CustomField>;
  savedViews: ById<SavedView>;
  recurring?: ById<Recurring>;
  trash?: ById<TrashItem>;
  goals?: ById<Goal>;
  automations?: ById<Automation>;
  pageTemplates?: ById<PageTemplateRecord>;
};

const byKey = <T>(items: T[] | undefined, key: (item: T) => string): ById<T> => {
  const out: ById<T> = {};
  for (const item of items ?? []) out[key(item)] = item;
  return out;
};

const id = (item: { id: string }) => item.id;

/** A workspace as saved in a v3 file. */
export function toRecord(workspace: Workspace): WorkspaceRecord {
  const { sprint: _active, ...rest } = normalizeWorkspace(workspace);
  return {
    ...rest,
    workflow: { ...rest.workflow, statuses: byKey(rest.workflow.statuses, id) },
    users: byKey(rest.users, id),
    memberships: byKey(rest.memberships, (membership) => membership.userId),
    issues: byKey(rest.issues, id),
    pages: byKey(rest.pages, id),
    sprints: byKey(rest.sprints, id),
    releases: byKey(rest.releases, id),
    labels: byKey(rest.labels, (label) => label.name.toLowerCase()),
    customFields: byKey(rest.customFields, id),
    savedViews: byKey(rest.savedViews, id),
    recurring: byKey(rest.recurring, id),
    trash: byKey(rest.trash, id),
    goals: byKey(rest.goals, id),
    automations: byKey(rest.automations, id),
    pageTemplates: byKey(rest.pageTemplates, id),
  };
}

const values = <T>(map: ById<T> | T[] | undefined): T[] => (Array.isArray(map) ? map : Object.values(map ?? {}));

/**
 * The workspace the app works with, from a v3 record. Lists keep the order
 * they were saved in; statuses go by position. Anything two merged devices
 * left inconsistent is settled by `repair`.
 */
export function fromRecord(record: WorkspaceRecord): Workspace {
  const statuses = values(record.workflow.statuses).sort((a, b) => a.position - b.position);
  return repair(normalizeWorkspace({
    ...record,
    workflow: { ...record.workflow, statuses },
    users: values(record.users),
    memberships: values(record.memberships),
    sprint: null,
    issues: values(record.issues).sort((a, b) => a.number - b.number),
    pages: values(record.pages),
    sprints: values(record.sprints),
    releases: values(record.releases),
    labels: values(record.labels),
    customFields: values(record.customFields),
    savedViews: values(record.savedViews),
    recurring: values(record.recurring),
    trash: values(record.trash),
    goals: values(record.goals),
    automations: values(record.automations),
    pageTemplates: values(record.pageTemplates),
  }));
}

/** True when `value` looks like a v3 workspace record rather than a v2 workspace (arrays). */
export function isRecord(value: unknown): value is WorkspaceRecord {
  return Boolean(value && typeof value === "object" && !Array.isArray((value as { issues?: unknown }).issues));
}
