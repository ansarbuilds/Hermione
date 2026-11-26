"use client";

import { useParams } from "next/navigation";
import { ErrorView } from "@/components/error-view";

/** Errors inside a workspace keep the sidebar; only the content area shows this. */
export default function WorkspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const params = useParams<{ workspace: string }>();
  return <ErrorView error={error} reset={reset} home={`/w/${params.workspace}`} />;
}
