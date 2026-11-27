import type { PageTemplateRecord, Workspace } from "@hermione/domain";
import { CoreError, type Ctx, invalid } from "./context";

/** Page templates a team saves for itself (C34), shown beside the built-in ones. */
export function savePageTemplate(
  workspace: Workspace,
  input: { id?: string; name: string; description?: string; icon?: string; title: string; body: string },
  ctx: Ctx,
): string {
  const name = input.name.trim().slice(0, 80);
  if (!name) invalid("Give the template a name.");
  const fields = {
    name,
    description: (input.description ?? "").trim().slice(0, 200),
    icon: [...(input.icon ?? "").trim()].slice(0, 2).join("") || "📝",
    title: input.title.slice(0, 200),
    body: input.body.slice(0, 200_000),
  };
  const list = workspace.pageTemplates ?? [];
  if (input.id) {
    const found = list.find((item) => item.id === input.id);
    if (!found) throw new CoreError("That template no longer exists.", "not_found");
    Object.assign(found, fields);
    return found.id;
  }
  if (list.length >= 100) invalid("A project can keep up to 100 page templates.");
  const template: PageTemplateRecord = { id: ctx.id(), ...fields };
  workspace.pageTemplates = [...list, template];
  return template.id;
}

export function deletePageTemplate(workspace: Workspace, id: string) {
  workspace.pageTemplates = (workspace.pageTemplates ?? []).filter((item) => item.id !== id);
}
