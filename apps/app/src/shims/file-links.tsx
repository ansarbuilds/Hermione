import type { Attachment } from "@hermione/domain";
import { inTauri } from "@hermione/core/tauri";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "@/components/toaster";
import { backupFileName, csvFileName, issuesCsv, markdownFileName } from "@/lib/export";
import { markdownExport, zip } from "@hermione/core";
import { exportStore, loadWorkspace, readAttachmentFile } from "../data";
import { saveFile } from "../files";

// Stands in for apps/web/components/file-links.tsx. There's no server to
// serve files, so exports are built in the page and attachments are read from
// the store: shown from blob: addresses, and saved to Downloads in the
// desktop app (its window can't download).

export const isImage = (file: Attachment) => /^image\/(png|jpeg|gif|webp|avif)$/.test(file.contentType);

async function give(name: string, make: () => Promise<string | Uint8Array>, type: string, open = false) {
  try {
    const saved = await saveFile(name, await make(), type, open);
    if (inTauri()) toast({ message: `Saved ${saved} to Downloads.`, tone: "success" });
  } catch (error) {
    toast({ message: error instanceof Error ? error.message : "Couldn't save the file.", tone: "error" });
  }
}

export function TextFileButton({ name, type, make, className, children }: { name: string; type: string; make: () => Promise<string>; className?: string; children: ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => void give(name, make, type)}>
      {children}
    </button>
  );
}

export function ExportLink({ slug, format, className, children }: { slug: string; format: "json" | "csv" | "markdown"; className?: string; children: ReactNode }) {
  const run = () =>
    format === "csv"
      ? give(csvFileName(slug), async () => {
          const workspace = await loadWorkspace(slug);
          if (!workspace) throw new Error("This project no longer exists.");
          return issuesCsv(workspace);
        }, "text/csv")
      : format === "markdown"
        ? give(markdownFileName(slug), async () => {
            const workspace = await loadWorkspace(slug);
            if (!workspace) throw new Error("This project no longer exists.");
            return zip(markdownExport(workspace));
          }, "application/zip")
        : give(backupFileName(), async () => JSON.stringify(await exportStore(), null, 2), "application/json");
  return (
    <button type="button" className={className} onClick={() => void run()}>
      {children}
    </button>
  );
}

// One blob: address per attachment while the page is open.
const urls = new Map<string, Promise<string | null>>();

async function bytesOf(file: Attachment): Promise<Uint8Array> {
  const data = await readAttachmentFile(file.id);
  if (!data) throw new Error(`${file.name} is missing from this Mac.`);
  return data;
}

function blobUrl(file: Attachment): Promise<string | null> {
  let url = urls.get(file.id);
  if (!url) {
    url = bytesOf(file)
      .then((data) => URL.createObjectURL(new Blob([data as BlobPart], { type: isImage(file) ? file.contentType : "application/octet-stream" })))
      .catch(() => null);
    urls.set(file.id, url);
  }
  return url;
}

/** Opens an image (a new tab, or Preview on the Mac); saves anything else. */
export function AttachmentLink({ file, download, className, children }: { slug: string; file: Attachment; download?: boolean; className?: string; children: ReactNode }) {
  const inline = !download && isImage(file);
  async function open() {
    if (inTauri() || !inline) return give(file.name, () => bytesOf(file), file.contentType, inline);
    const url = await blobUrl(file);
    if (url) window.open(url, "_blank", "noopener");
  }
  return (
    <a
      href="#"
      className={className}
      onClick={(event) => {
        event.preventDefault();
        void open();
      }}
    >
      {children}
    </a>
  );
}

export function AttachmentImage({ file }: { slug: string; file: Attachment }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void blobUrl(file).then((url) => live && setSrc(url));
    return () => {
      live = false;
    };
  }, [file]);
  return src ? <img src={src} alt="" /> : <span className="attachment-placeholder" aria-hidden />;
}
