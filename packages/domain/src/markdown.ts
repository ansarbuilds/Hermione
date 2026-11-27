export type MarkdownBlock =
  | { type: "p"; text: string }
  | { type: "h"; level: 1 | 2 | 3; text: string; id: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "tasks"; items: { checked: boolean; text: string }[] }
  | { type: "quote"; text: string }
  | { type: "code"; text: string; lang?: string }
  | { type: "table"; head: string[]; rows: string[][]; align: ("left" | "center" | "right" | null)[] }
  | { type: "hr" }
  /** A live issue list (C31): a line "/issues status:open label:web". */
  | { type: "issues"; query: string };

const TASK = /^[-*]\s\[( |x|X)\]\s/;
const BULLET = /^[-*]\s/;
const ORDERED = /^\d+\.\s/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const RULE = /^(-{3,}|\*{3,}|_{3,})\s*$/;
const ISSUES = /^\/issues(?:\s+(.*))?$/;

/** The anchor id for a heading: lower-case words joined by hyphens. */
export function headingId(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[`*_[\]()]/g, "")
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 80) || "section"
  );
}

function isTableRow(line: string): boolean {
  return line.trim().startsWith("|") && line.trim().endsWith("|") && line.trim().length > 1;
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isSpecial(line: string): boolean {
  return (
    HEADING.test(line) ||
    BULLET.test(line) ||
    line.startsWith("> ") ||
    line.startsWith("```") ||
    ORDERED.test(line) ||
    RULE.test(line) ||
    ISSUES.test(line.trim()) ||
    isTableRow(line)
  );
}

export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replaceAll("\r\n", "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  const ids = new Map<string, number>();
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      index += 1;
      continue;
    }

    if (line.startsWith("```")) {
      const lang = line.slice(3).trim() || undefined;
      const collected: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").startsWith("```")) {
        collected.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push(lang ? { type: "code", text: collected.join("\n"), lang } : { type: "code", text: collected.join("\n") });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const text = heading[2] ?? "";
      const base = headingId(text);
      const seen = ids.get(base) ?? 0;
      ids.set(base, seen + 1);
      const level = Math.min(3, heading[1]!.length) as 1 | 2 | 3;
      blocks.push({ type: "h", level, text, id: seen ? `${base}-${seen + 1}` : base });
      index += 1;
      continue;
    }

    const issues = ISSUES.exec(line.trim());
    if (issues) {
      blocks.push({ type: "issues", query: (issues[1] ?? "").trim() });
      index += 1;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ type: "hr" });
      index += 1;
      continue;
    }

    if (line.startsWith("> ")) {
      const quoted: string[] = [];
      while (index < lines.length && (lines[index] ?? "").startsWith("> ")) {
        quoted.push((lines[index] ?? "").slice(2));
        index += 1;
      }
      blocks.push({ type: "quote", text: quoted.join(" ") });
      continue;
    }

    if (TASK.test(line)) {
      const items: { checked: boolean; text: string }[] = [];
      while (index < lines.length && TASK.test(lines[index] ?? "")) {
        const current = lines[index] ?? "";
        items.push({ checked: /\[(x|X)\]/.test(current.slice(0, 6)), text: current.replace(TASK, "") });
        index += 1;
      }
      blocks.push({ type: "tasks", items });
      continue;
    }

    if (BULLET.test(line)) {
      const items: string[] = [];
      while (index < lines.length && BULLET.test(lines[index] ?? "") && !TASK.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").slice(2));
        index += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    if (ORDERED.test(line)) {
      const items: string[] = [];
      while (index < lines.length && ORDERED.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(ORDERED, ""));
        index += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    if (isTableRow(line) && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[index + 1] ?? "")) {
      const head = cells(line);
      const align = cells(lines[index + 1] ?? "").map((cell) =>
        cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : cell.startsWith(":") ? "left" : null,
      );
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && isTableRow(lines[index] ?? "")) {
        rows.push(cells(lines[index] ?? ""));
        index += 1;
      }
      blocks.push({ type: "table", head, rows, align });
      continue;
    }

    const paragraph = [line];
    index += 1;
    while (index < lines.length && (lines[index] ?? "").trim() !== "" && !isSpecial(lines[index] ?? "")) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    blocks.push({ type: "p", text: paragraph.join(" ") });
  }

  return blocks;
}

/** Headings for a table of contents. */
export function outline(source: string): { level: 1 | 2 | 3; text: string; id: string }[] {
  return parseMarkdown(source)
    .filter((block): block is Extract<MarkdownBlock, { type: "h" }> => block.type === "h")
    .map(({ level, text, id }) => ({ level, text, id }));
}

/** @handles mentioned in a piece of text. */
export function mentions(text: string): string[] {
  return [...new Set([...text.matchAll(/(?:^|[\s(])@([a-z0-9_-]{2,32})\b/gi)].map((match) => match[1]!.toLowerCase()))];
}
