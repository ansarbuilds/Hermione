/** A project's badge: its emoji, or the first letters of its key, on its colour (C30). */
export function ProjectBadge({ project, small = false }: { project: { key: string; icon?: string | null; color?: string | null }; small?: boolean }) {
  return (
    <span className={`project-badge${small ? " small" : ""}`} data-color={project.color ?? undefined} data-emoji={project.icon ? true : undefined} aria-hidden="true">
      {project.icon || project.key.slice(0, 2)}
    </span>
  );
}
