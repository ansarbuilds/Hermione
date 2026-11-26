import type { TreePage } from "@/components/page-tree";

export function treePages(pages: { id: string; title: string; slug: string; parentId: string | null; position: number; icon?: string | null; status: string }[]): TreePage[] {
  return pages.map((page) => ({
    id: page.id,
    title: page.title,
    slug: page.slug,
    parentId: page.parentId,
    position: page.position,
    icon: page.icon ?? null,
    archived: page.status === "archived",
  }));
}
