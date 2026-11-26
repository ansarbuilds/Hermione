type Kind = "board" | "search" | "inbox" | "pages" | "roadmap" | "release";

/**
 * Small drawings for empty screens. Shapes use the theme's tokens so they read
 * in light and dark; the accent gradient is the only colour.
 */
export function EmptyArt({ kind, size = 132 }: { kind: Kind; size?: number }) {
  const id = `art-${kind}`;
  return (
    <svg className="empty-art" width={size} height={size * 0.72} viewBox="0 0 180 130" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <ellipse cx="90" cy="118" rx="70" ry="7" fill="var(--chip)" />
      {kind === "board" ? (
        <g>
          {[0, 1, 2].map((i) => (
            <rect key={i} x={22 + i * 48} y="18" width="40" height="88" rx="9" fill="var(--lane)" stroke="var(--line-strong)" />
          ))}
          <rect x="27" y="28" width="30" height="20" rx="5" fill="var(--card)" stroke="var(--line-strong)" />
          <rect x="75" y="28" width="30" height="20" rx="5" fill="var(--card)" stroke="var(--line-strong)" />
          <g className="art-float">
            <rect x="118" y="44" width="34" height="22" rx="5" fill={`url(#${id}-g)`} />
            <rect x="124" y="51" width="18" height="3" rx="1.5" fill="#fff" opacity="0.85" />
            <rect x="124" y="57" width="11" height="3" rx="1.5" fill="#fff" opacity="0.6" />
          </g>
        </g>
      ) : null}
      {kind === "search" ? (
        <g>
          <rect x="30" y="22" width="92" height="84" rx="12" fill="var(--card)" stroke="var(--line-strong)" />
          {[0, 1, 2, 3].map((i) => (
            <rect key={i} x="44" y={38 + i * 15} width={i % 2 ? 48 : 64} height="6" rx="3" fill="var(--chip)" />
          ))}
          <g className="art-float">
            <circle cx="122" cy="66" r="22" fill="none" stroke={`url(#${id}-g)`} strokeWidth="7" />
            <path d="M138 82 l16 16" stroke={`url(#${id}-g)`} strokeWidth="9" strokeLinecap="round" />
          </g>
        </g>
      ) : null}
      {kind === "inbox" ? (
        <g>
          <path d="M34 62 L90 24 L146 62 V104 a8 8 0 0 1 -8 8 H42 a8 8 0 0 1 -8 -8 Z" fill="var(--card)" stroke="var(--line-strong)" />
          <path d="M34 62 L90 96 L146 62" fill="none" stroke="var(--line-strong)" />
          <g className="art-float">
            <circle cx="132" cy="34" r="14" fill={`url(#${id}-g)`} />
            <path d="M125 34 l5 5 l9 -10" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
      ) : null}
      {kind === "pages" ? (
        <g>
          <rect x="52" y="20" width="70" height="90" rx="10" fill="var(--card)" stroke="var(--line-strong)" transform="rotate(-8 87 65)" />
          <rect x="62" y="18" width="70" height="90" rx="10" fill="var(--card)" stroke="var(--line-strong)" />
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x="74" y={36 + i * 12} width={i === 0 ? 34 : i % 2 ? 46 : 40} height={i === 0 ? 7 : 5} rx="2.5" fill={i === 0 ? `url(#${id}-g)` : "var(--chip)"} />
          ))}
          <g className="art-float">
            <circle cx="138" cy="30" r="10" fill={`url(#${id}-g)`} />
            <path d="M134 30 h8 M138 26 v8" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
          </g>
        </g>
      ) : null}
      {kind === "roadmap" || kind === "release" ? (
        <g>
          {[0, 1, 2].map((i) => (
            <line key={i} x1="24" x2="156" y1={36 + i * 26} y2={36 + i * 26} stroke="var(--line)" />
          ))}
          <rect x="34" y="28" width="58" height="16" rx="6" fill="var(--chip)" stroke="var(--line-strong)" />
          <rect x="70" y="54" width="70" height="16" rx="6" fill="var(--chip)" stroke="var(--line-strong)" />
          <g className="art-float">
            <rect x="52" y="80" width="84" height="16" rx="6" fill={`url(#${id}-g)`} />
            {kind === "release" ? <path d="M146 72 v30 M146 72 h16 l-4 6 l4 6 h-16" stroke={`url(#${id}-g)`} strokeWidth="3" fill="none" strokeLinejoin="round" /> : null}
          </g>
        </g>
      ) : null}
    </svg>
  );
}
