import { markdownExport, zip } from "@hermione/core";
import { backupFileName, csvFileName, issuesCsv, markdownFileName } from "@/lib/export";
import { exportStore } from "@/lib/local-store";
import { getWorkspace } from "@/lib/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) return new Response("Not found", { status: 404 });
  const format = new URL(request.url).searchParams.get("format");
  if (format === "markdown") {
    return new Response(zip(markdownExport(result.workspace)) as BodyInit, {
      headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${markdownFileName(slug)}"` },
    });
  }
  if (format === "csv") {
    return new Response(issuesCsv(result.workspace), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${csvFileName(slug)}"` },
    });
  }
  return new Response(JSON.stringify(await exportStore(), null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${backupFileName()}"` },
  });
}
