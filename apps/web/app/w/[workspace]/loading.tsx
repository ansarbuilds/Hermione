/** Shown while a workspace page loads: the page's shape, shimmering. */
export default function Loading() {
  return (
    <div className="skeleton-page" role="status" aria-busy="true" aria-label="Loading">
      <div className="sk sk-eyebrow" />
      <div className="sk sk-title" />
      <div className="sk sk-line" />
      <div className="sk-grid">
        {Array.from({ length: 4 }, (_, column) => (
          <div key={column} className="sk-column">
            {Array.from({ length: 3 - (column % 2) }, (_, card) => (
              <div key={card} className="sk sk-card" style={{ animationDelay: `${(column * 3 + card) * 60}ms` }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
