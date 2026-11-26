import { readRevision } from "@/lib/local-store";

export const dynamic = "force-dynamic";

/** The store's save counter; open windows poll it to notice changes made elsewhere. */
export async function GET() {
  return Response.json({ revision: await readRevision() }, { headers: { "Cache-Control": "no-store" } });
}
