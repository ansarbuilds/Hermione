import { parseMarkdown, type MarkdownBlock } from "@hermione/domain";
import type { ReactNode } from "react";

function richText(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(pattern)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    if (token.startsWith("`")) nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    else nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    key += 1;
    last = index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function BlockView({ block }: { block: MarkdownBlock }) {
  switch (block.type) {
    case "h": {
      const Tag = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
      return <Tag>{richText(block.text)}</Tag>;
    }
    case "ul":
      return (
        <ul>
          {block.items.map((item, index) => (
            <li key={`${index}-${item}`}>{richText(item)}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol>
          {block.items.map((item, index) => (
            <li key={`${index}-${item}`}>{richText(item)}</li>
          ))}
        </ol>
      );
    case "quote":
      return <blockquote>{richText(block.text)}</blockquote>;
    case "code":
      return (
        <pre>
          <code>{block.text}</code>
        </pre>
      );
    default:
      return <p>{richText(block.text)}</p>;
  }
}

export function Markdown({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className="markdown">
      {blocks.map((block, index) => (
        <BlockView key={`${block.type}-${index}`} block={block} />
      ))}
    </div>
  );
}
