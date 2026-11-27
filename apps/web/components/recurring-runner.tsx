"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { localDay } from "@hermione/core";
import { runRecurring } from "@/app/w/[workspace]/settings/recurring-actions";
import { purgeTrash } from "@/app/w/[workspace]/settings/trash-actions";
import { toast } from "./toaster";

/** Makes recurring issues that are due (C6), once per project per day, when a project opens. */
export function RecurringRunner({ slug, due, staleTrash = false }: { slug: string; due: boolean; staleTrash?: boolean }) {
  const router = useRouter();
  // Anything in the Trash past 30 days is deleted for good (C24).
  useEffect(() => {
    if (staleTrash) void purgeTrash(slug, null);
  }, [slug, staleTrash]);
  useEffect(() => {
    if (!due) return;
    // The person's own calendar day, not UTC.
    void runRecurring(slug, localDay()).then((result) => {
      if (!result.ok || !result.value.length) return;
      toast({ message: `${result.value.length === 1 ? `${result.value[0]} is` : `${result.value.join(", ")} are`} due today (recurring).`, tone: "success" });
      router.refresh();
    });
  }, [slug, due, router]);
  return null;
}
