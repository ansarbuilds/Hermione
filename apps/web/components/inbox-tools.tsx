"use client";

import { markInboxRead } from "@/app/w/[workspace]/issues/work-actions";
import { Icon } from "./icons";
import { useAction } from "./use-action";

export function MarkInboxRead({ slug }: { slug: string }) {
  const { run, pending } = useAction();
  return (
    <button type="button" className="button button-ghost" disabled={pending} onClick={() => run(() => markInboxRead(slug), "Marked as read.")}>
      <Icon name="check" size={15} />
      Mark all as read
    </button>
  );
}
