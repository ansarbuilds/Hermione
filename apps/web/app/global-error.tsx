"use client";

/** Last resort when the root layout itself fails; it can't rely on the app's styles. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "-apple-system, system-ui, sans-serif", background: "#f5f5fa", color: "#0e1124" }}>
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Hermione hit a problem.</h1>
          <p style={{ color: "#545a73", margin: "0 0 20px" }}>Your work is saved in the workspace file. Reloading usually fixes this.</p>
          <button type="button" onClick={reset} style={{ font: "inherit", fontWeight: 600, padding: "10px 18px", border: 0, borderRadius: 10, background: "#4353ff", color: "#fff", cursor: "pointer" }}>
            Reload
          </button>
        </main>
      </body>
    </html>
  );
}
