"use client";

import { addAttachments } from "@/app/w/[workspace]/issues/work-actions";

/** Saves pasted or dropped files on an issue (C4); screenshots get a readable name. */
export function attachTo(slug: string, issueId: string) {
  return async (files: File[]) => {
    const form = new FormData();
    const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", ".");
    for (const file of files) {
      const named = /^image\.(png|jpe?g|gif|webp)$/i.test(file.name) ? new File([file], `Screenshot ${stamp}.${file.name.split(".").pop()}`, { type: file.type }) : file;
      form.append("files", named);
    }
    const result = await addAttachments(slug, issueId, form);
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };
}
