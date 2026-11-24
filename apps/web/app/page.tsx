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
          <p className="eyebrow">Project tracking and team knowledge</p>
          <h1>Issues, boards, and pages.</h1>
          <p className="lede">
            Hermione is an independent workspace for the work teams already track on a board and
            explain in a handbook: projects, workflows, sprints, and a page tree beside the issues.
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
          <div className="mini-board">
            {columns.map((column) => (
              <div key={column.status.id} className="mini-column">
                <header>
                  <h2>{column.status.name}</h2>
                  <span>{column.issues.length}</span>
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
        </section>
        <section className="pillars">
          <article>
            <h2>Track</h2>
            <p>Issues carry a key, a type, a parent, a priority, labels, and a comment thread.</p>
          </article>
          <article>
            <h2>Arrange</h2>
            <p>The active sprint sits on a kanban board. Everything else waits on the backlog.</p>
          </article>
          <article>
            <h2>Explain</h2>
            <p>A space holds a page tree, so the reason for the work lives next to the work.</p>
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
