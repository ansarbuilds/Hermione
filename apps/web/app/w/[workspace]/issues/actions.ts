"use server";

import { redirect } from "next/navigation";
import type { IssueFields } from "@hermione/core";
import type { IssueType, Priority } from "@hermione/domain";
import { commit } from "@/lib/commit";
import { getWorkspace } from "@/lib/workspace";

export type IssueFormState = { error: string | null; values?: Record<string, string>; attempt?: number };

function failed(state: IssueFormState, form: FormData, error: string): IssueFormState {
  const values: Record<string, string> = {};
  for (const [name, value] of form.entries()) if (typeof value === "string") values[name] = value;
  return { error, values, attempt: (state.attempt ?? 0) + 1 };
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** The form's fields as typed values. The core checks them. */
function fieldsFrom(form: FormData): IssueFields {
  const points = text(form, "storyPoints");
  return {
    summary: text(form, "summary"),
    description: text(form, "description"),
    type: text(form, "type") as IssueType,
    priority: text(form, "priority") as Priority,
    statusId: text(form, "statusId"),
    assigneeId: text(form, "assigneeId") || null,
    parentId: text(form, "parentId") || null,
    sprintId: text(form, "sprintId") || null,
    storyPoints: points === "" ? null : Number(points),
    dueOn: text(form, "dueOn") || null,
    labels: text(form, "labels").split(","),
  } as IssueFields;
}

const message = (error: unknown) => (error instanceof Error && error.message ? error.message : "That didn't save. Try again.");

export async function createIssue(slug: string, state: IssueFormState, form: FormData): Promise<IssueFormState> {
  let key: string;
  try {
    ({ key } = await commit(slug, { type: "issue.create", fields: fieldsFrom(form) }));
  } catch (error) {
    return failed(state, form, message(error));
  }
  redirect(`/w/${slug}/issues/${key}`);
}

export async function updateIssue(
  slug: string,
  issueId: string,
  state: IssueFormState,
  form: FormData,
): Promise<IssueFormState> {
  const result = await getWorkspace(slug);
  const existing = result?.workspace.issues.find((issue) => issue.id === issueId);
  if (!existing) return failed(state, form, "That issue no longer exists.");
  try {
    await commit(slug, { type: "issue.update", issueIds: [issueId], fields: fieldsFrom(form) });
  } catch (error) {
    return failed(state, form, message(error));
  }
  redirect(`/w/${slug}/issues/${existing.key}`);
}
