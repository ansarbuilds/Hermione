export type ActionResult<T = void> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Run a server action body and return its outcome as data. Production builds
 * hide thrown messages from the client, so errors travel back this way.
 * Next.js redirects and not-found signals are rethrown untouched.
 */
export async function attempt<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    const digest = (error as { digest?: string })?.digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR")) throw error;
    // Refusals ("Add a summary.") are expected; only log real failures.
    // On the server (Next) or in the desktop app (Rust keeps the log); never from a plain browser tab.
    if ((typeof window === "undefined" || "__TAURI_INTERNALS__" in window) && (error as Error)?.name !== "CoreError") void import("./diagnostics").then((m) => m.logError("action", error)).catch(() => {});
    return { ok: false, error: error instanceof Error && error.message ? error.message : "That didn't save. Try again." };
  }
}
