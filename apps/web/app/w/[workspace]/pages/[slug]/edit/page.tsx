import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageForm } from "@/components/page-form";
import { parentOptions } from "@/lib/page-options";
import { getWorkspace } from "@/lib/workspace";
import { updatePage } from "../../actions";

type Params = { workspace: string; slug: string };

export const metadata: Metadata = { title: "Edit page" };

export default async function EditPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug, slug: pageSlug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();
  const base = `/w/${workspace.slug}`;
  const pageHref = `${base}/pages/${page.slug}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Link href={`${base}/pages`}>{workspace.space.name}</Link>
            <span aria-hidden="true"> / </span>
            <Link href={pageHref}>{page.title}</Link>
          </p>
          <h1>Edit page</h1>
        </div>
      </header>
      <PageForm
        action={updatePage.bind(null, workspace.slug, page.id)}
        page={page}
        parents={parentOptions(workspace.pages, page.id)}
        cancelHref={pageHref}
        submitLabel="Save changes"
      />
    </section>
  );
}
