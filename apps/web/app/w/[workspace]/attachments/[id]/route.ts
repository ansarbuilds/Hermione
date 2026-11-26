import { readAttachmentFile } from "@/lib/local-store";
import { getWorkspace } from "@/lib/workspace";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ workspace: string; id: string }> }) {
  const { workspace: slug, id } = await params;
  const result = await getWorkspace(slug);
  const meta = result?.workspace.issues.flatMap((issue) => issue.attachments ?? []).find((file) => file.id === id);
  if (!meta) return new Response("Not found", { status: 404 });
  const data = await readAttachmentFile(id);
  if (!data) return new Response("Not found", { status: 404 });
  const download = new URL(request.url).searchParams.has("download");
  // Only images render inline; everything else downloads, so no uploaded HTML runs on this origin.
  const inline = !download && /^image\/(png|jpeg|gif|webp|avif)$/.test(meta.contentType);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": inline ? meta.contentType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
