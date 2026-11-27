"use server";

import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";
import { deleteAttachmentFile } from "@/lib/local-store";

// The Trash (C24): deleted issues and pages, kept 30 days.

export async function restoreFromTrash(slug: string, ids: string[]) {
  return attempt(() => commit(slug, { type: "trash.restore", ids }));
}

/** Delete for good: these items, or (null) everything past 30 days. Their files go too. */
export async function purgeTrash(slug: string, ids: string[] | null) {
  return attempt(async () => {
    const { attachmentIds } = await commit(slug, { type: "trash.purge", ids });
    await Promise.all(attachmentIds.map(deleteAttachmentFile));
    return attachmentIds.length;
  });
}
