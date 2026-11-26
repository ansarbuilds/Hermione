import Link from "next/link";
import { notFound } from "next/navigation";
import { PageForm } from "@/components/page-form";
import { parentOptions } from "@/lib/page-options";
import { updatePage } from "@/app/w/[workspace]/pages/actions";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function EditPageView({ workspace, pageSlug }: { workspace: Workspace; pageSlug: string }) {
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();
  const base = `/w/${workspace.slug}`;
  const pageHref = `${base}/pages/${page.slug}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="crumbs">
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
