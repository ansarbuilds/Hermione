import { describeDiagram, layoutFlow, layoutSequence, parseDiagram, textWidth, type FlowLayout, type SequenceLayout } from "@hermione/domain";

/** A ```mermaid block drawn as SVG (C33). Kinds Hermione doesn't draw show their text. */
export function Diagram({ source }: { source: string }) {
  const diagram = parseDiagram(source);
  if (diagram.kind === "unsupported") {
    return (
      <figure className="diagram diagram-text">
        <pre data-lang="mermaid">
          <code>{source}</code>
        </pre>
        <figcaption className="muted">{diagram.reason} The text stays as written, and exports draw it in Obsidian and GitHub.</figcaption>
      </figure>
    );
  }
  const label = describeDiagram(diagram);
  return (
    <figure className="diagram">
      {diagram.kind === "flow" ? <Flow layout={layoutFlow(diagram)} label={label} /> : <Sequence layout={layoutSequence(diagram)} label={label} />}
      <details className="diagram-source">
        <summary>Diagram text</summary>
        <pre data-lang="mermaid">
          <code>{source}</code>
        </pre>
      </details>
    </figure>
  );
}

function Markers({ id }: { id: string }) {
  return (
    <defs>
      <marker id={`${id}-arrow`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" className="diagram-head" />
      </marker>
      <marker id={`${id}-open`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse">
        <path d="M 1 1 L 9 5 L 1 9" className="diagram-head-open" />
      </marker>
    </defs>
  );
}

/** A stable id per diagram text, for the arrow markers. */
const idFor = (text: string) => `d${[...text].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0, 7).toString(36).replace("-", "n")}`;

function Flow({ layout, label }: { layout: FlowLayout; label: string }) {
  const id = idFor(JSON.stringify(layout.nodes.map((node) => node.id)) + layout.edges.length);
  return (
    <svg className="diagram-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} role="img" aria-label={label}>
      <Markers id={id} />
      {layout.edges.map((edge, index) => (
        <path key={index} d={edge.path} className={`diagram-edge diagram-edge-${edge.style}`} markerEnd={edge.arrow ? `url(#${id}-arrow)` : undefined} />
      ))}
      {layout.nodes.map((node) => {
        const cx = node.x + node.width / 2;
        const cy = node.y + node.height / 2;
        return (
          <g key={node.id} className="diagram-node">
            {node.shape === "diamond" ? (
              <polygon points={`${cx},${node.y} ${node.x + node.width},${cy} ${cx},${node.y + node.height} ${node.x},${cy}`} />
            ) : node.shape === "circle" ? (
              <circle cx={cx} cy={cy} r={node.width / 2} />
            ) : (
              <rect x={node.x} y={node.y} width={node.width} height={node.height} rx={node.shape === "stadium" ? node.height / 2 : node.shape === "round" ? 14 : 6} />
            )}
            {node.shape === "subroutine" ? (
              <path d={`M ${node.x + 8} ${node.y} V ${node.y + node.height} M ${node.x + node.width - 8} ${node.y} V ${node.y + node.height}`} />
            ) : null}
            <text x={cx} y={cy} dominantBaseline="central" textAnchor="middle">
              {node.label}
            </text>
          </g>
        );
      })}
      {layout.edges.map((edge, index) =>
        edge.labelAt ? (
          <g key={`l${index}`} className="diagram-label">
            <rect x={edge.labelAt.x - textWidth(edge.label, 12) / 2 - 6} y={edge.labelAt.y - 10} width={textWidth(edge.label, 12) + 12} height={20} rx={5} />
            <text x={edge.labelAt.x} y={edge.labelAt.y} dominantBaseline="central" textAnchor="middle">
              {edge.label}
            </text>
          </g>
        ) : null,
      )}
    </svg>
  );
}

function Sequence({ layout, label }: { layout: SequenceLayout; label: string }) {
  const id = idFor(layout.actors.map((actor) => actor.id).join() + layout.rows.length);
  const bottom = layout.height - 8;
  return (
    <svg className="diagram-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} role="img" aria-label={label}>
      <Markers id={id} />
      {layout.actors.map((actor) => (
        <g key={actor.id} className="diagram-node">
          <line x1={actor.mid} x2={actor.mid} y1={actor.y + actor.height} y2={bottom} className="diagram-lifeline" />
          <rect x={actor.x} y={actor.y} width={actor.width} height={actor.height} rx={6} />
          <text x={actor.mid} y={actor.y + actor.height / 2} dominantBaseline="central" textAnchor="middle">
            {actor.label}
          </text>
        </g>
      ))}
      {layout.rows.map((row, index) => {
        if (row.kind === "note") {
          return (
            <g key={index} className="diagram-note">
              <rect x={row.x} y={row.y - 15} width={row.width} height={row.height} rx={4} />
              <text x={row.x + row.width / 2} y={row.y} dominantBaseline="central" textAnchor="middle">
                {row.text}
              </text>
            </g>
          );
        }
        const self = row.from === row.to;
        const marker = row.arrow === "filled" ? `url(#${id}-arrow)` : row.arrow === "open" || row.arrow === "async" ? `url(#${id}-open)` : undefined;
        const path = self ? `M ${row.x1} ${row.y} h 36 v 18 h -34` : `M ${row.x1} ${row.y} H ${row.x2 + (row.x2 > row.x1 ? -2 : 2)}`;
        return (
          <g key={index} className="diagram-message">
            <path d={path} className={`diagram-edge ${row.dashed ? "diagram-edge-dotted" : "diagram-edge-solid"}`} markerEnd={marker} />
            {row.arrow === "cross" ? <path d={`M ${row.x2 - 5} ${row.y - 5} l 10 10 m 0 -10 l -10 10`} className="diagram-edge diagram-edge-solid" /> : null}
            <text x={self ? row.x1 + 42 : (row.x1 + row.x2) / 2} y={self ? row.y + 9 : row.y - 8} textAnchor={self ? "start" : "middle"} dominantBaseline={self ? "central" : "auto"} className="diagram-message-text">
              {row.text}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
