"use client";

import type { Attachment } from "@hermione/domain";
import type { ReactNode } from "react";

// Links to files Hermione makes or keeps: exports and attachments. Here the
// Node server serves them; the new app swaps this file for one that builds
// them in the page (apps/app/src/shims/file-links.tsx).

export function ExportLink({ slug, format, className, children }: { slug: string; format: "json" | "csv" | "markdown"; className?: string; children: ReactNode }) {
  return (
    <a className={className} href={`/w/${slug}/export?format=${format}`} download>
      {children}
    </a>
  );
}

/** Save text the page already has (the assistant's training data) as a file. */
export function TextFileButton({ name, type, make, className, children }: { name: string; type: string; make: () => Promise<string>; className?: string; children: ReactNode }) {
  async function save() {
    try {
      const url = URL.createObjectURL(new Blob([await make()], { type }));
      const link = Object.assign(document.createElement("a"), { href: url, download: name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (error) {
      const { toast } = await import("./toaster");
      toast({ message: error instanceof Error ? error.message : "Couldn't save the file.", tone: "error" });
    }
  }
  return (
    <button type="button" className={className} onClick={() => void save()}>
      {children}
    </button>
  );
}

const href = (slug: string, file: Attachment) => `/w/${slug}/attachments/${file.id}`;
export const isImage = (file: Attachment) => /^image\/(png|jpeg|gif|webp|avif)$/.test(file.contentType);

/** Opens an image in a new tab; downloads anything else. */
export function AttachmentLink({ slug, file, download, className, children }: { slug: string; file: Attachment; download?: boolean; className?: string; children: ReactNode }) {
  const inline = !download && isImage(file);
  return (
    <a href={inline ? href(slug, file) : `${href(slug, file)}?download`} target={inline ? "_blank" : undefined} rel="noreferrer" className={className}>
      {children}
    </a>
  );
}

export function AttachmentImage({ slug, file }: { slug: string; file: Attachment }) {
  return <img src={href(slug, file)} alt="" loading="lazy" />;
}
