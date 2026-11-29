import { initials } from "@/lib/format";

// Flat, muted tones that keep white initials readable (4.5:1 or better).
const tones = ["#3b5bdb", "#0b6aa2", "#2f6b4f", "#9a4d16", "#8a3b55", "#5b5f6b", "#6b5a2e"] as const;

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return h;
}

/** A person's initials on a colour that stays the same for the same name. */
export function Avatar({
  name,
  size = 24,
  label,
  className,
}: {
  name: string | null;
  size?: number;
  /** Spoken text; defaults to the name. Pass "" to hide from assistive tech. */
  label?: string;
  className?: string;
}) {
  if (!name) {
    return (
      <span className={`avatar avatar-empty ${className ?? ""}`} style={{ width: size, height: size }} title="Unassigned">
        <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
        </svg>
        <span className="sr-only">Unassigned</span>
      </span>
    );
  }
  const tone = tones[hash(name) % tones.length];
  const spoken = label ?? name;
  return (
    <span
      className={`avatar ${className ?? ""}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.4)),
        backgroundColor: tone,
        color: "#fff",
      }}
      title={name}
    >
      <span aria-hidden="true">{initials(name)}</span>
      {spoken ? <span className="sr-only">{spoken}</span> : null}
    </span>
  );
}
