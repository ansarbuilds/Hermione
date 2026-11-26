"use client";

import { addExamples } from "@/app/examples-actions";
import { undoLast } from "@/app/w/[workspace]/settings/actions";
import { Icon } from "./icons";
import { toast } from "./toaster";
import { useAction } from "./use-action";

const labels = { issues: "Add example issues", epic: "Add an example epic", pages: "Add example pages" } as const;

/** Fill an empty screen with a few realistic examples. One Undo removes them all. */
export function ExampleButton({ slug, kind, onDone }: { slug: string; kind: keyof typeof labels; onDone?: () => void }) {
  const { run, pending } = useAction();
  return (
    <button
      type="button"
      className="button button-sm button-ghost"
      disabled={pending}
      onClick={async () => {
        const result = await run(() => addExamples(slug, kind));
        if (!result || !result.ok) return;
        onDone?.();
        toast({
          message: `Added ${result.value} example${result.value === 1 ? "" : "s"}.`,
          tone: "success",
          action: { label: "Undo", run: () => void run(() => undoLast(slug, "undo"), "Examples removed.") },
        });
      }}
    >
      <Icon name="sparkles" size={14} /> {labels[kind]}
    </button>
  );
}
