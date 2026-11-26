import Link from "next/link";
import { boardColumns, demoWorkspace } from "@hermione/domain";
import { LogoGlyph } from "@/components/app-shell";
import { Avatar } from "@/components/avatar";
import { Icon, PriorityIcon, TypeIcon, type IconName } from "@/components/icons";

const columns = boardColumns(demoWorkspace);
const users = new Map(demoWorkspace.users.map((user) => [user.id, user.name]));

const features: { icon: IconName; title: string; body: string; tone: string }[] = [
  {
    icon: "board",
    title: "A board that moves",
    body: "Drag a card to the next column. The move is saved the moment it lands.",
    tone: "blue",
  },
  {
    icon: "backlog",
    title: "A ranked backlog",
    body: "Everything not in the sprint waits here, in the order you'll pick it up.",
    tone: "violet",
  },
  {
    icon: "issues",
    title: "Issues with shape",
    body: "Epics, stories, tasks, bugs, and subtasks, each with priority, points, and a parent.",
    tone: "green",
  },
  {
    icon: "pages",
    title: "A handbook beside it",
    body: "Pages in a tree, written in Markdown, with every saved version kept.",
    tone: "amber",
  },
  {
    icon: "hard-drive",
    title: "One file, on your machine",
    body: "No account and no server to trust. Delete the file and the sample comes back.",
    tone: "pink",
  },
  {
    icon: "command",
    title: "Jump anywhere",
    body: "Press ⌘K and type a key or a few letters of a title to open it.",
    tone: "teal",
  },
];

export default function HomePage() {
  return (
    <div className="landing">
      <div className="landing-bg" aria-hidden="true">
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="orb orb-c" />
        <span className="grid-mask" />
      </div>

      <header className="topbar">
        <Link className="brand" href="/">
          <span className="mark" aria-hidden="true">
            <LogoGlyph />
          </span>
          Hermione
        </Link>
        <nav className="topnav" aria-label="Sample workspace">
          <Link href="/w/hermione/board">Board</Link>
          <Link href="/w/hermione/backlog">Backlog</Link>
          <Link href="/w/hermione/issues">Issues</Link>
          <Link href="/w/hermione/pages">Pages</Link>
        </nav>
        <Link className="button button-sm" href="/w/hermione/board">
          Open workspace
          <Icon name="arrow-right" size={14} strokeWidth={2.2} />
        </Link>
      </header>

      <main>
        <section className="hero">
          <p className="hero-badge">
            <span className="hero-badge-dot" aria-hidden="true" />
            Local-first · Apache-2.0 · No account
          </p>
          <h1>
            A board for the work.
            <br />
            <em>Pages for the why.</em>
          </h1>
          <p className="lede">
            Hermione is a personal workspace: issues, a sprint board, a backlog, and a handbook you can edit. The
            workflows are the familiar ones. The workspace is yours, saved to a file on this machine.
          </p>
          <div className="actions">
            <Link className="button button-lg button-glow" href="/w/hermione/board">
              View the board
              <Icon name="arrow-right" size={16} strokeWidth={2.2} />
            </Link>
            <Link className="button button-lg button-ghost" href="/w/hermione/pages/getting-started">
              <Icon name="book" size={16} />
              Read the handbook
            </Link>
          </div>
        </section>

        <section className="preview" aria-label="Sample board">
          <div className="window">
            <div className="window-bar" aria-hidden="true">
              <span className="lights">
                <i />
                <i />
                <i />
              </span>
              <span className="window-title">
                <Icon name="board" size={12} />
                {demoWorkspace.sprint?.name ?? "Board"} · {demoWorkspace.project.name}
              </span>
              <span className="window-spacer" />
            </div>
            <div className="mini-board">
              {columns.map((column, c) => (
                <div key={column.status.id} className="mini-column" data-status={column.status.key}>
                  <header>
                    <h2>
                      <span className="dot" data-status={column.status.key} aria-hidden="true" />
                      {column.status.name}
                    </h2>
                    <span className="count">{column.issues.length}</span>
                  </header>
                  {column.issues.slice(0, 2).map((issue, i) => {
                    const assignee = issue.assigneeId ? users.get(issue.assigneeId) ?? null : null;
                    return (
                      <Link
                        key={issue.id}
                        href={`/w/hermione/issues/${issue.key}`}
                        className="mini-card"
                        style={{ "--i": c * 2 + i } as React.CSSProperties}
                      >
                        <span className="mini-card-top">
                          <TypeIcon type={issue.type} size={14} />
                          <span className="mono">{issue.key}</span>
                        </span>
                        <span className="mini-card-title">{issue.summary}</span>
                        <span className="mini-card-foot">
                          <PriorityIcon priority={issue.priority} size={14} />
                          <span className="points">{issue.storyPoints ?? "–"}</span>
                          <Avatar name={assignee} size={20} label="" />
                        </span>
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="float-chip float-chip-a" aria-hidden="true">
            <span className="float-chip-icon">
              <Icon name="check" size={14} strokeWidth={2.6} />
            </span>
            <span>
              <strong>Saved</strong>
              <span>workspace.json</span>
            </span>
          </div>
          <div className="float-chip float-chip-b" aria-hidden="true">
            <kbd>⌘</kbd>
            <kbd>K</kbd>
            <span>Jump to HER-5</span>
          </div>
        </section>

        <section className="features" aria-labelledby="features-title">
          <div className="section-intro">
            <p className="eyebrow">
              <Icon name="sparkles" size={13} />
              What's inside
            </p>
            <h2 id="features-title">Everything a small project needs. Nothing it has to sign up for.</h2>
          </div>
          <ul className="feature-grid">
            {features.map((feature, index) => (
              <li key={feature.title} className="feature" data-tone={feature.tone} style={{ "--i": index } as React.CSSProperties}>
                <span className="feature-icon">
                  <Icon name={feature.icon} size={20} />
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="cta">
          <h2>Your sprint is already set up.</h2>
          <p>Open the sample workspace and move a card. It's all saved on this machine.</p>
          <Link className="button button-lg button-glow" href="/w/hermione/board">
            Open the workspace
            <Icon name="arrow-right" size={16} strokeWidth={2.2} />
          </Link>
        </section>
      </main>

      <footer className="landing-foot">
        <span className="brand brand-sm">
          <span className="mark" aria-hidden="true">
            <LogoGlyph />
          </span>
          Hermione
        </span>
        <p>Apache-2.0. Original code for familiar project and knowledge workflows.</p>
      </footer>
    </div>
  );
}
