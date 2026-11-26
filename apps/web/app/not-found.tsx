import Link from "next/link";

export default function NotFound() {
  return (
    <main className="missing">
      <h1>That page is not in the workspace.</h1>
      <p>The link may be out of date, or the page may have been renamed.</p>
      <Link className="button" href="/">
        Back home
      </Link>
    </main>
  );
}
