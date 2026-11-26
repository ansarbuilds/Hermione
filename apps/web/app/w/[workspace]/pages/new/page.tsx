import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageForm } from "@/components/page-form";
import { parentOptions } from "@/lib/page-options";
import { pageTemplates } from "@/lib/templates";
import { getWorkspace } from "@/lib/workspace";
import { createPage } from "../actions";

export const metadata: Metadata = { title: "New page" };

export default async function NewPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ parent?: string; template?: string }>;
}) {
  const { workspace: slug } = await params;
  const { parent, template: templateId } = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const base = `/w/${workspace.slug}`;
  const parentPage = workspace.pages.find((page) => page.slug === parent);
  const templates = pageTemplates();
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
                <span className="muted">{item.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
