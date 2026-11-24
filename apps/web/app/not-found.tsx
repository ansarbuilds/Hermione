import Link from "next/link";

export default function NotFound() {
  return (
    <main className="missing">
      <p className="eyebrow">404</p>
      <h1>That page is not in the workspace.</h1>
      <Link className="button" href="/">
        Back home
      </Link>
    </main>
  );
}
