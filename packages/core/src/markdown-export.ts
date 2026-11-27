import type { Issue, Page, Workspace } from "@hermione/domain";

/**
 * Everything in a project as a folder of Markdown files (C38), the way Obsidian
 * and other note apps read them: pages nested as folders, one file per issue
 * with its fields up top, and links between them as [[wiki links]].
 */

const safe = (name: string) => name.replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Untitled";
const yaml = (value: string) => (/^[\w .,@()-]*$/.test(value) && value.trim() === value && value !== "" ? value : JSON.stringify(value));

function frontmatter(fields: Record<string, string | number | string[] | null | undefined>): string {
  const lines = Object.entries(fields).flatMap(([name, value]) => {
    if (value === null || value === undefined || value === "") return [];
    if (Array.isArray(value)) return value.length ? [`${name}:`, ...value.map((item) => `  - ${yaml(item)}`)] : [];
    return [`${name}: ${typeof value === "number" ? value : yaml(value)}`];
  });
  return lines.length ? `---\n${lines.join("\n")}\n---\n\n` : "";
}

export function markdownExport(workspace: Workspace): { path: string; data: string }[] {
  const root = safe(workspace.project.name || workspace.name);
  const users = new Map(workspace.users.map((user) => [user.id, user.name]));
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status.name]));
  const sprints = new Map((workspace.sprints ?? []).map((sprint) => [sprint.id, sprint.name]));
  const issueById = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const pageById = new Map(workspace.pages.map((page) => [page.id, page]));
  const issueName = (issue: Issue) => safe(`${issue.key} ${issue.summary}`);

  // Each page's file name, kept unique among its siblings.
  const pageNames = new Map<string, string>();
  const taken = new Set<string>();
  for (const page of [...workspace.pages].sort((a, b) => a.position - b.position)) {
    let name = safe(page.title);
    for (let n = 2; taken.has(`${page.parentId}/${name.toLowerCase()}`); n++) name = `${safe(page.title)} ${n}`;
    taken.add(`${page.parentId}/${name.toLowerCase()}`);
    pageNames.set(page.id, name);
  }
  const hasChildren = new Set(workspace.pages.map((page) => page.parentId).filter(Boolean));
  function pagePath(page: Page): string {
    const parts: string[] = [];
    for (let at: Page | undefined = page.parentId ? pageById.get(page.parentId) : undefined, guard = 0; at && guard < 50; at = at.parentId ? pageById.get(at.parentId) : undefined, guard++) parts.unshift(pageNames.get(at.id)!);
    // A page with subpages becomes a folder holding its own note of the same name.
    if (hasChildren.has(page.id)) parts.push(pageNames.get(page.id)!);
    return [root, "Pages", ...parts, `${pageNames.get(page.id)}.md`].join("/");
  }

  // Issue keys and links to pages in text become wiki links.
  const keyRe = new RegExp(`\\b(${workspace.issues.map((issue) => issue.key.replace(/[-]/g, "\\-")).join("|") || "$^"})\\b`, "g");
  const bySlug = new Map(workspace.pages.map((page) => [page.slug, page]));
  function linkify(text: string): string {
    return text
      .replace(/\[([^\]]+)\]\(\/w\/[^/)]+\/pages\/([a-z0-9-]+)\)/g, (whole, label: string, slug: string) => {
        const page = bySlug.get(slug);
        return page ? `[[${pageNames.get(page.id)}|${label}]]` : whole;
      })
      .replace(keyRe, (key) => {
        const issue = workspace.issues.find((item) => item.key === key);
        return issue ? `[[${issueName(issue)}|${key}]]` : key;
      });
  }

  const files: { path: string; data: string }[] = [];
  for (const page of workspace.pages) {
    const head = frontmatter({
      title: page.title,
      author: users.get(page.authorId),
      updated: page.updatedAt,
      status: page.status === "archived" ? "archived" : null,
      tags: page.labels ?? [],
    });
    const comments = page.comments.length ? `\n\n## Comments\n\n${page.comments.map((comment) => `- **${users.get(comment.authorId) ?? "Someone"}** (${comment.createdAt.slice(0, 10)}): ${linkify(comment.body).replace(/\n/g, " ")}`).join("\n")}` : "";
    files.push({ path: pagePath(page), data: `${head}# ${page.title}\n\n${linkify(page.body.trim())}${comments}\n` });
  }
  for (const issue of workspace.issues) {
    const parent = issue.parentId ? issueById.get(issue.parentId) : undefined;
    const head = frontmatter({
      key: issue.key,
      type: issue.type,
      status: statuses.get(issue.statusId),
      priority: issue.priority,
      assignee: issue.assigneeId ? users.get(issue.assigneeId) : null,
      reporter: users.get(issue.reporterId),
      points: issue.storyPoints,
      sprint: issue.sprintId ? sprints.get(issue.sprintId) : null,
      parent: parent ? `[[${issueName(parent)}]]` : null,
      due: issue.dueOn,
      created: issue.createdAt,
      updated: issue.updatedAt,
      archived: issue.archived ? "yes" : null,
      tags: issue.labels,
    });
    const children = workspace.issues.filter((item) => item.parentId === issue.id);
    const sub = children.length ? `\n\n## Child issues\n\n${children.map((child) => `- [[${issueName(child)}|${child.key}]] ${child.summary}`).join("\n")}` : "";
    const comments = (issue.comments ?? []).length ? `\n\n## Comments\n\n${issue.comments.map((comment) => `- **${users.get(comment.authorId) ?? "Someone"}** (${comment.createdAt.slice(0, 10)}): ${linkify(comment.body).replace(/\n/g, " ")}`).join("\n")}` : "";
    files.push({ path: `${root}/Issues/${issueName(issue)}.md`, data: `${head}# ${issue.key} ${issue.summary}\n\n${linkify((issue.description ?? "").trim())}${sub}${comments}\n` });
  }
  files.push({
    path: `${root}/README.md`,
    data: `# ${workspace.project.name}\n\nExported from Hermione on ${new Date().toISOString().slice(0, 10)}: ${workspace.pages.length} pages and ${workspace.issues.length} issues, as plain Markdown. Open this folder in Obsidian or any editor.\n`,
  });
  return files;
}
