import Link from "next/link";
import type { Backlink } from "@hermione/core";
import { Icon } from "./icons";

/** "Linked from": the issues and pages that mention this one (C32). */
export function Backlinks({ links }: { links: Backlink[] }) {
  if (!links.length) return null;
  return (
    <section className="panel-section backlinks" aria-labelledby="backlinks-title">
      <h2 id="backlinks-title" className="section-title">
        <Icon name="link" size={16} />
        Linked from <span className="count">{links.length}</span>
      </h2>
      <ul>
        {links.map((link) => (
          <li key={`${link.kind}-${link.id}`}>
            <Link href={link.href}>
              <Icon name={link.kind === "issue" ? "issues" : "pages"} size={14} />
              {link.kind === "issue" ? <span className="mono">{link.label}</span> : null}
              <span>{link.title}</span>
              {link.where === "comment" ? <span className="muted">in a comment</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
