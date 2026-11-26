/** Log server errors to Hermione's own log file (Settings → About → Copy diagnostics). */
export async function onRequestError(error: unknown, request: { path: string; method: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logError } = await import("./lib/diagnostics");
  await logError(`${request.method} ${request.path.split("?")[0]}`, error);
}
