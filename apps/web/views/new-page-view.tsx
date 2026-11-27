import Link from "next/link";
import { PageForm } from "@/components/page-form";
import { parentOptions } from "@/lib/page-options";
import { pageTemplates } from "@/lib/templates";
import { DeleteTemplate } from "@/components/page-tools";
import { can } from "@hermione/domain";
import { currentMember } from "@hermione/core";
import { createPage } from "@/app/w/[workspace]/pages/actions";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function NewPageView({ workspace, parent, templateId }: { workspace: Workspace; parent?: string; templateId?: string }) {
  const base = `/w/${workspace.slug}`;
  const parentPage = workspace.pages.find((page) => page.slug === parent);
  // The team's own templates (C34) come first, then the built-in ones.
  const own = (workspace.pageTemplates ?? []).map((item) => ({ ...item, id: `custom-${item.id}`, recordId: item.id }));
  const templates = [...own, ...pageTemplates().map((item) => ({ ...item, recordId: null as string | null }))];
  const me = currentMember(workspace);
  const canManage = Boolean(me && can(me.membership, "page.create"));
  const template = templates.find((item) => item.id === templateId);
  const query = (id: string) => `${base}/pages/new?${new URLSearchParams({ ...(parent ? { parent } : {}), template: id })}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="crumbs">
            <Link href={`${base}/pages`}>{workspace.space.name}</Link>
            {parentPage ? (
              <>
                <span aria-hidden="true"> / </span>
                <Link href={`${base}/pages/${parentPage.slug}`}>{parentPage.title}</Link>
              </>
            ) : null}
          </p>
          <h1>{template ? (template.id === "blank" ? "New page" : `New ${template.name.toLowerCase()}`) : "Start a page"}</h1>
          {!template ? <p className="lede">Pick a starting point. You can change everything afterwards.</p> : null}
        </div>
      </header>
      {template ? (
        <PageForm
          action={createPage.bind(null, workspace.slug)}
          parents={parentOptions(workspace.pages)}
          defaultParentId={parentPage?.id ?? null}
          template={{ title: template.title, body: template.body, icon: template.id === "blank" ? null : template.icon }}
          cancelHref={parentPage ? `${base}/pages/${parentPage.slug}` : `${base}/pages`}
          submitLabel="Create page"
        />
      ) : (
        <ul className="template-grid">
          {templates.map((item, index) => (
            <li key={item.id} style={{ "--i": index } as React.CSSProperties}>
              <Link href={query(item.id)}>
                <span className="template-icon" aria-hidden="true">{item.icon}</span>
                <strong>{item.name}</strong>
                <span className="muted">{item.description || (item.recordId ? "Saved by your team." : "")}</span>
              </Link>
              {item.recordId && canManage ? <DeleteTemplate slug={workspace.slug} id={item.recordId} name={item.name} /> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
