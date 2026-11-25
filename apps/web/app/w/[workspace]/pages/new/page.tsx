import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageForm } from "@/components/page-form";
import { parentOptions } from "@/lib/page-options";
import { getWorkspace } from "@/lib/workspace";
import { createPage } from "../actions";

export const metadata: Metadata = { title: "New page" };

export default async function NewPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ parent?: string }>;
}) {
  const { workspace: slug } = await params;
  const { parent } = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const base = `/w/${workspace.slug}`;
  const parentPage = workspace.pages.find((page) => page.slug === parent);

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Link href={`${base}/pages`}>{workspace.space.name}</Link>
          </p>
          <h1>New page</h1>
        </div>
      </header>
      <PageForm
        action={createPage.bind(null, workspace.slug)}
        parents={parentOptions(workspace.pages)}
        defaultParentId={parentPage?.id ?? null}
        cancelHref={parentPage ? `${base}/pages/${parentPage.slug}` : `${base}/pages`}
        submitLabel="Create page"
      />
    </section>
  );
}
