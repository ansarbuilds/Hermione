import Link from "next/link";
import { boardColumns, demoWorkspace } from "@hermione/domain";

const columns = boardColumns(demoWorkspace);

export default function HomePage() {
  return (
    <div className="landing">
      <header className="topbar">
        <Link className="brand" href="/">
          <span className="mark" aria-hidden="true">
            H
          </span>
          Hermione
        </Link>
        <Link className="button" href="/w/hermione/board">
          Open the sample
        </Link>
      </header>
      <main>
        <section className="hero">
          <p className="eyebrow">Your work, and the notes beside it</p>
          <h1>A board for the work. Pages for the why.</h1>
          <p className="lede">
            Hermione is a personal workspace: issues, a sprint board, a backlog, and a handbook you
            can edit. The workflows are the familiar ones. The workspace is yours.
          </p>
          <div className="actions">
            <Link className="button" href="/w/hermione/board">
              View the board
            </Link>
            <Link className="button button-ghost" href="/w/hermione/pages/getting-started">
              Read the handbook
            </Link>
          </div>
        </section>
        <section className="preview" aria-label="Sample board">
          <div className="stage">
          <div className="mini-board">
            {columns.map((column) => (
              <div key={column.status.id} className="mini-column">
                <header>
                  <h2>
                    <span className="dot" data-status={column.status.key} aria-hidden="true" />
                    {column.status.name}
                  </h2>
                  <span className="count">{column.issues.length}</span>
                </header>
                {column.issues.slice(0, 2).map((issue) => (
                  <Link key={issue.id} href={`/w/hermione/issues/${issue.key}`} className="mini-card">
                    <span className="mono">{issue.key}</span>
                    <span>{issue.summary}</span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
          </div>
        </section>
        <section className="pillars">
          <article>
            <h2>Track</h2>
            <p>Each issue has a key, a type, a priority, and a place to write down what changed.</p>
          </article>
          <article>
            <h2>Arrange</h2>
            <p>The sprint lives on a board you can drag. Everything else waits on the backlog.</p>
          </article>
          <article>
            <h2>Explain</h2>
            <p>Pages sit next to the issues, so the reason for the work stays with the work.</p>
          </article>
        </section>
        <section className="facts">
          <p>
            <strong>{demoWorkspace.issues.length}</strong> sample issues
          </p>
          <p>
            <strong>{demoWorkspace.pages.length}</strong> handbook pages
          </p>
          <p>
            <strong>{demoWorkspace.workflow.statuses.length}</strong> workflow statuses
          </p>
        </section>
      </main>
      <footer className="landing-foot">
        <p>Apache-2.0. Original code for familiar project and knowledge workflows.</p>
      </footer>
    </div>
  );
}
