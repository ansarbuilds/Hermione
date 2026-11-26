import Link from "next/link";

export default function CaptureDone() {
  return (
    <main className="capture capture-done">
      <p>Saved to the backlog.</p>
      <Link href="/capture" className="button button-sm">Capture another</Link>
    </main>
  );
}
