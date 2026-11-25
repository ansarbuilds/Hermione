import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageTree } from "@/components/page-tree";
import { getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Pages" };

export default async function PagesIndex({
  params,
}: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const base = `/w/${workspace.slug}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">{workspace.space.key}</p>
          <h1>{workspace.space.name}</h1>
          <p className="lede">{workspace.space.description}</p>
        </div>
        {result.source === "fixture" ? (
          <Link href={`${base}/pages/new`} className="button">
            New page
          </Link>
        ) : null}
      </header>
      <div className="page-layout">
        <PageTree pages={workspace.pages} base={base} />
        <ul className="page-index">
          {workspace.pages
            .slice()
            .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title))
            .map((page) => (
              <li key={page.id}>
                <Link href={`${base}/pages/${page.slug}`}>{page.title}</Link>
              </li>
            ))}
        </ul>
      </div>
    </section>
  );
}
