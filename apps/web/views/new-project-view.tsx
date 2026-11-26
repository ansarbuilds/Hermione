import Link from "next/link";
import { LogoGlyph } from "@/components/app-shell";
import { NewProjectForm } from "@/components/new-project";

/** Start a project, or open one you have. Shared by the Next.js page and the Vite app. */
export function NewProjectView({ workspaces }: { workspaces: { slug: string; name: string; key: string }[] }) {
  return (
    <div className="landing new-project">
      <div className="landing-bg" aria-hidden="true">
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="orb orb-c" />
        <span className="grid-mask" />
      </div>
      <main className="new-project-main">
        <Link className="brand" href="/">
          <span className="mark" aria-hidden="true">
            <LogoGlyph />
          </span>
          Hermione
        </Link>
        <h1>Start a project</h1>
        <p className="lede">A board, a backlog and a handbook of its own, saved on this machine next to your other projects.</p>
        <NewProjectForm />
        {workspaces.length ? (
          <div className="existing">
            <p className="muted">Or open one you have:</p>
            <ul>
              {workspaces.map((item) => (
                <li key={item.slug}>
                  <Link href={`/w/${item.slug}`} className="chip">
                    <span className="mono">{item.key}</span> {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </main>
    </div>
  );
}
