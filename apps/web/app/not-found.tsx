import Link from "next/link";
import { EmptyArt } from "@/components/illustrations";
import { Icon } from "@/components/icons";

export default function NotFound() {
  return (
    <main className="missing">
      <EmptyArt kind="search" size={180} />
      <h1>That isn't in the workspace.</h1>
      <p>The link may be out of date, or the issue or page was renamed, archived or deleted.</p>
      <div className="missing-actions">
        <Link className="button" href="/app">
          <Icon name="sparkles" size={15} /> Go to your workspace
        </Link>
        <Link className="button button-ghost" href="/">
          Home page
        </Link>
      </div>
    </main>
  );
}
