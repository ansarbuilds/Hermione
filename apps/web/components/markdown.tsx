import { parseMarkdown, type Attachment, type MarkdownBlock } from "@hermione/domain";
import { AttachmentImage } from "./file-links";
import { Diagram } from "./diagram";
import type { ReactNode } from "react";

export type IssueRef = { key: string; summary: string; statusKey: string; statusName: string; href: string };
type Context = { users?: { handle: string; name: string }[]; issues?: Map<string, IssueRef>; slug?: string; files?: Map<string, Attachment>; taskAction?: (text: string) => ReactNode; issueQuery?: (query: string) => ReactNode };

// One pattern, tried left to right. Order matters: code first so nothing inside it is parsed.
const INLINE =
  /(`[^`]+`)|(!\[[^\]]*\]\([^)\s]+\))|(\[[^\]]+\]\([^)\s]+\))|(\*\*[^*]+\*\*)|(~~[^~]+~~)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(https?:\/\/[^\s<)]+)|((?:^|(?<=[\s(]))@[a-z0-9_-]{2,32})|(\b[A-Z][A-Z0-9]{1,9}-\d+\b)/gi;

function safeHref(url: string): string | null {
  if (/^(https?:|mailto:)/i.test(url)) return url;
  if (url.startsWith("/") || url.startsWith("#")) return url;
  return null;
}

function inline(text: string, ctx: Context, keyPrefix = "i"): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    const key = `${keyPrefix}-${n++}`;
    if (match[1]) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (match[2]) {
      const [, alt, src] = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(token)!;
      const pasted = /^attachment:([A-Za-z0-9-]+)$/.exec(src!);
      if (pasted) {
        const file = ctx.files?.get(pasted[1]!);
        nodes.push(
          file && ctx.slug ? (
            <span key={key} className="pasted-image" title={alt || file.name}>
              <AttachmentImage slug={ctx.slug} file={file} />
            </span>
          ) : (
            <span key={key} className="muted">
              [image: {alt || "removed"}]
            </span>
          ),
        );
        last = index + token.length;
        continue;
      }
      const href = safeHref(src!);
      // eslint-disable-next-line @next/next/no-img-element
      nodes.push(href ? <img key={key} src={href} alt={alt ?? ""} loading="lazy" /> : token);
    } else if (match[3]) {
      const [, label, url] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token)!;
      const href = safeHref(url!);
      nodes.push(
        href ? (
          <a key={key} href={href} {...(/^https?:/.test(href) ? { target: "_blank", rel: "noreferrer" } : {})}>
            {inline(label!, ctx, key)}
          </a>
        ) : (
          label
        ),
      );
    } else if (match[4]) {
      nodes.push(<strong key={key}>{inline(token.slice(2, -2), ctx, key)}</strong>);
    } else if (match[5]) {
      nodes.push(<del key={key}>{inline(token.slice(2, -2), ctx, key)}</del>);
    } else if (match[6]) {
      nodes.push(<em key={key}>{inline(token.slice(1, -1), ctx, key)}</em>);
    } else if (match[7]) {
      nodes.push(
        <a key={key} href={token} target="_blank" rel="noreferrer">
          {token}
        </a>,
      );
    } else if (match[8]) {
      const handle = token.slice(1).toLowerCase();
      const user = ctx.users?.find((item) => item.handle.toLowerCase() === handle);
      nodes.push(
        user ? (
          <span key={key} className="mention" title={user.name}>
            @{user.name}
          </span>
        ) : (
          token
        ),
      );
    } else if (match[9]) {
      const ref = ctx.issues?.get(token.toUpperCase());
      nodes.push(
        ref ? (
          <a key={key} href={ref.href} className="issue-chip" data-status={ref.statusKey} title={`${ref.summary} · ${ref.statusName}`}>
            <span className="dot" data-status={ref.statusKey} aria-hidden="true" />
            {ref.key}
          </a>
        ) : (
          token
        ),
      );
    }
    last = index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function BlockView({ block, ctx }: { block: MarkdownBlock; ctx: Context }) {
  switch (block.type) {
    case "h": {
      const Tag = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
      return (
        <Tag id={block.id}>
          {inline(block.text, ctx)}
          <a className="heading-anchor" href={`#${block.id}`} aria-label="Link to this section">
            #
          </a>
        </Tag>
      );
    }
    case "ul":
      return (
        <ul>
          {block.items.map((item, index) => (
            <li key={index}>{inline(item, ctx)}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol>
          {block.items.map((item, index) => (
            <li key={index}>{inline(item, ctx)}</li>
          ))}
        </ol>
      );
    case "tasks":
      return (
        <ul className="task-list">
          {block.items.map((item, index) => (
            <li key={index} data-checked={item.checked}>
              <span className="task-box" aria-hidden="true">
                {item.checked ? "✓" : ""}
              </span>
              <span className="sr-only">{item.checked ? "Done: " : "To do: "}</span>
              <span>{inline(item.text, ctx)}</span>
              {ctx.taskAction && !item.checked && !/^[A-Z][A-Z0-9]{1,9}-\d+\s*$/.test(item.text.trim()) ? ctx.taskAction(item.text) : null}
            </li>
          ))}
        </ul>
      );
    case "quote":
      return <blockquote>{inline(block.text, ctx)}</blockquote>;
    case "code":
      if (block.lang === "mermaid") return <Diagram source={block.text} />;
      return (
        <pre data-lang={block.lang}>
          <code>{block.text}</code>
        </pre>
      );
    case "hr":
      return <hr />;
    case "issues":
      return ctx.issueQuery ? <>{ctx.issueQuery(block.query)}</> : <p className="muted">/issues {block.query}</p>;
    case "table":
      return (
        <div className="md-table">
          <table>
            <thead>
              <tr>
                {block.head.map((cell, index) => (
                  <th key={index} style={{ textAlign: block.align[index] ?? undefined }}>
                    {inline(cell, ctx)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {block.head.map((_, c) => (
                    <td key={c} style={{ textAlign: block.align[c] ?? undefined }}>
                      {inline(row[c] ?? "", ctx)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return <p>{inline(block.text, ctx)}</p>;
  }
}

export function Markdown({
  source,
  users,
  issues,
  slug,
  files,
  taskAction,
  issueQuery,
}: {
  source: string;
  users?: { handle: string; name: string }[];
  issues?: IssueRef[] | Map<string, IssueRef>;
  slug?: string;
  files?: Map<string, Attachment>;
  /** Shown after each open to-do line, e.g. "Make an issue" (C21). */
  taskAction?: (text: string) => ReactNode;
  /** Renders a "/issues …" line as a live list (C31). */
  issueQuery?: (query: string) => ReactNode;
}) {
  const blocks = parseMarkdown(source);
  const ctx: Context = {
    slug,
    files,
    users,
    taskAction,
    issueQuery,
    issues: issues instanceof Map ? issues : issues ? new Map(issues.map((ref) => [ref.key, ref])) : undefined,
  };
  return (
    <div className="markdown">
      {blocks.map((block, index) => (
        <BlockView key={`${block.type}-${index}`} block={block} ctx={ctx} />
      ))}
    </div>
  );
}
