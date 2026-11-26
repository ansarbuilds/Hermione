export type UpdateInfo = { available: boolean; current: string; latest: string | null; url: string | null; reason?: string };

/** Compare this build with the latest GitHub release (the Node server asks GitHub). */
export async function updateInfo(): Promise<UpdateInfo> {
  const response = await fetch("/api/update-check");
  return response.json();
}
