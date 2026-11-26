"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "./toaster";

/** Run a server action, refresh the page's data, and toast the outcome. */
export function useAction() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setPending(true);
      try {
        const result = await fn();
        if (result && typeof result === "object" && "ok" in result) {
          const outcome = result as { ok: boolean; error?: string; value?: unknown };
          if (!outcome.ok) {
            toast({ message: outcome.error ?? "That didn't save. Try again.", tone: "error" });
            return undefined;
          }
        }
        router.refresh();
        if (success) toast({ message: success, tone: "success" });
        return result;
      } catch (error) {
        const message = error instanceof Error && error.message ? error.message : "That didn't save. Try again.";
        // Next.js redirects travel as errors; let them through.
        if (message === "NEXT_REDIRECT" || (error as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw error;
        toast({ message, tone: "error" });
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [router],
  );
  return { run, pending };
}
