"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Icon } from "./icons";

/** What a person sees when a page fails: what happened, and two ways out. */
export function ErrorView({ error, reset, home = "/app" }: { error: Error & { digest?: string }; reset: () => void; home?: string }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="missing error-view" role="alert">
      <span className="error-mark" aria-hidden="true">
        <Icon name="flag" size={26} />
      </span>
      <h1>This page didn't load.</h1>
      <p>Your work is safe: everything is saved in the workspace file, with a daily backup. Try again, or go back to the workspace.</p>
      <div className="missing-actions">
        <button type="button" className="button" onClick={reset}>
          <Icon name="history" size={15} /> Try again
        </button>
        <Link className="button button-ghost" href={home}>
          Back to the workspace
        </Link>
      </div>
      {error.digest ? <p className="muted error-code">Reference {error.digest}</p> : null}
    </main>
  );
}
