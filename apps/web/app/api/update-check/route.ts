export const dynamic = "force-dynamic";

function newer(a: string, b: string) {
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

/** Compare this build with the latest GitHub release. */
export async function GET() {
  const current = process.env.HERMIONE_VERSION ?? "0.4.1";
  try {
    const response = await fetch("https://api.github.com/repos/ansarbuilds/Hermione/releases/latest", {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Hermione-desktop" },
      cache: "no-store",
    });
    if (response.status === 404) {
      return Response.json({ available: false, current, latest: null, url: null, reason: `No published release to compare with yet. You have ${current}.` });
    }
    if (!response.ok) throw new Error(String(response.status));
    const release = (await response.json()) as { tag_name: string; html_url: string };
    return Response.json({ available: newer(release.tag_name, current), current, latest: release.tag_name.replace(/^v/, ""), url: release.html_url });
  } catch {
    return Response.json({ available: false, current, latest: null, url: null, reason: "Couldn't reach GitHub to check for updates." }, { status: 200 });
  }
}
