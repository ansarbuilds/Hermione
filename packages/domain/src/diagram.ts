// Mermaid diagrams in Markdown (C33), without the Mermaid library: the two
// kinds people write most, flowcharts and sequence diagrams, parsed and laid
// out here and drawn as SVG by the app. Anything else keeps its text, and the
// Markdown export leaves ```mermaid blocks as they are, so Obsidian and GitHub
// still draw them.

export type FlowShape = "rect" | "round" | "stadium" | "circle" | "diamond" | "subroutine";
export type FlowNode = { id: string; label: string; shape: FlowShape };
export type FlowEdge = { from: string; to: string; label: string; style: "solid" | "dotted" | "thick"; arrow: boolean };
export type Flowchart = { kind: "flow"; direction: "TD" | "BT" | "LR" | "RL"; nodes: FlowNode[]; edges: FlowEdge[] };

export type SequenceMessage = { kind: "message"; from: string; to: string; text: string; dashed: boolean; arrow: "filled" | "open" | "cross" | "async" };
export type SequenceNote = { kind: "note"; over: string[]; side: "left" | "right" | "over"; text: string };
export type Sequence = { kind: "sequence"; actors: { id: string; label: string }[]; steps: (SequenceMessage | SequenceNote)[] };

export type Diagram = Flowchart | Sequence | { kind: "unsupported"; reason: string };

const LIMIT = 300; // nodes, edges or steps: past this a diagram is unreadable anyway

function statements(source: string): string[] {
  return source
    .replaceAll("\r\n", "\n")
    .split("\n")
    .flatMap((line) => line.split(";"))
    .map((line) => line.replace(/%%.*$/, "").trim())
    .filter(Boolean);
}

const unquote = (text: string) => text.trim().replace(/^"(.*)"$/, "$1").replace(/<br\s*\/?>/gi, " ").trim();

const SHAPES: [RegExp, FlowShape][] = [
  [/^\(\((.*?)\)\)/, "circle"],
  [/^\(\[(.*?)\]\)/, "stadium"],
  [/^\[\[(.*?)\]\]/, "subroutine"],
  [/^\[(.*?)\]/, "rect"],
  [/^\((.*?)\)/, "round"],
  [/^\{(.*?)\}/, "diamond"],
];

const EDGE = /^\s*(?:--\s*([^>|\-][^>|]*?)\s*(-->|---)|==\s*([^=>|][^=>|]*?)\s*(==>|===)|(-\.->|-\.-|==>|===|-->|---))\s*(?:\|([^|]*)\|)?\s*/;

function parseFlow(lines: string[], header: string): Diagram {
  const dir = (/^(?:graph|flowchart)\s+(TB|TD|BT|LR|RL)\b/i.exec(header)?.[1] ?? "TD").toUpperCase();
  const direction = (dir === "TB" ? "TD" : dir) as Flowchart["direction"];
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];

  const node = (id: string, label?: string, shape?: FlowShape) => {
    const existing = nodes.get(id);
    if (!existing) nodes.set(id, { id, label: label ?? id, shape: shape ?? "rect" });
    else if (label !== undefined) Object.assign(existing, { label, shape: shape ?? existing.shape });
    return id;
  };

  /** "A[Label] & B" at the start of `rest`: the ids, and what's left. */
  function group(rest: string): { ids: string[]; rest: string } | null {
    const ids: string[] = [];
    for (;;) {
      const match = /^\s*([A-Za-z0-9_]+)/.exec(rest);
      if (!match) return ids.length ? { ids, rest } : null;
      rest = rest.slice(match[0].length);
      let label: string | undefined;
      let shape: FlowShape | undefined;
      for (const [pattern, kind] of SHAPES) {
        const found = pattern.exec(rest);
        if (found) {
          label = unquote(found[1] ?? "");
          shape = kind;
          rest = rest.slice(found[0].length);
          break;
        }
      }
      rest = rest.replace(/^:::[A-Za-z0-9_-]+/, "");
      ids.push(node(match[1]!, label, shape));
      const and = /^\s*&\s*/.exec(rest);
      if (!and) return { ids, rest };
      rest = rest.slice(and[0].length);
    }
  }

  for (const line of lines) {
    if (/^(subgraph|end|direction|classDef|class|style|linkStyle|click)\b/.test(line)) continue;
    let parsed = group(line);
    if (!parsed) return { kind: "unsupported", reason: `Couldn't read “${line.slice(0, 40)}”.` };
    let rest = parsed.rest;
    while (rest.trim()) {
      const edge = EDGE.exec(rest);
      if (!edge) return { kind: "unsupported", reason: `Couldn't read “${line.slice(0, 40)}”.` };
      const arrowText = edge[2] ?? edge[4] ?? edge[5] ?? "-->";
      const label = unquote(edge[1] ?? edge[3] ?? edge[6] ?? "");
      const next = group(rest.slice(edge[0].length));
      if (!next) return { kind: "unsupported", reason: `An arrow in “${line.slice(0, 40)}” points nowhere.` };
      for (const from of parsed.ids) {
        for (const to of next.ids) {
          edges.push({ from, to, label, style: arrowText.includes(".") ? "dotted" : arrowText.startsWith("=") ? "thick" : "solid", arrow: arrowText.endsWith(">") });
        }
      }
      parsed = next;
      rest = next.rest;
    }
    if (nodes.size > LIMIT || edges.length > LIMIT) return { kind: "unsupported", reason: "This diagram is too big to draw here." };
  }
  if (!nodes.size) return { kind: "unsupported", reason: "The flowchart is empty." };
  return { kind: "flow", direction, nodes: [...nodes.values()], edges };
}

const MESSAGE = /^([^\s\-<>:+]+)\s*(-->>|->>|--x|-x|--\)|-\)|-->|->)\s*[+-]?\s*([^\s:]+)\s*:\s*(.*)$/;

function parseSequence(lines: string[]): Diagram {
  const actors = new Map<string, { id: string; label: string }>();
  const actor = (id: string, label?: string) => {
    if (!actors.has(id)) actors.set(id, { id, label: label ?? id });
    else if (label) actors.get(id)!.label = label;
    return id;
  };
  const steps: Sequence["steps"] = [];
  for (const line of lines) {
    const declared = /^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (declared) {
      actor(declared[1]!, declared[2] ? unquote(declared[2]) : undefined);
      continue;
    }
    const note = /^note\s+(left of|right of|over)\s+([^:]+):\s*(.*)$/i.exec(line);
    if (note) {
      const over = note[2]!.split(",").map((id) => actor(id.trim()));
      steps.push({ kind: "note", over, side: note[1]!.toLowerCase().startsWith("left") ? "left" : note[1]!.toLowerCase().startsWith("right") ? "right" : "over", text: unquote(note[3]!) });
      continue;
    }
    const message = MESSAGE.exec(line);
    if (message) {
      const kind = message[2]!;
      steps.push({
        kind: "message",
        from: actor(message[1]!),
        to: actor(message[3]!),
        text: unquote(message[4]!),
        dashed: kind.startsWith("--"),
        arrow: kind.endsWith(">>") ? "filled" : kind.endsWith("x") ? "cross" : kind.endsWith(")") ? "async" : "open",
      });
      continue;
    }
    if (/^(autonumber|activate|deactivate|loop|alt|else|opt|par|and|critical|break|rect|end|box)\b/i.test(line)) continue;
    return { kind: "unsupported", reason: `Couldn't read “${line.slice(0, 40)}”.` };
  }
  if (steps.length > LIMIT) return { kind: "unsupported", reason: "This diagram is too big to draw here." };
  if (!actors.size) return { kind: "unsupported", reason: "The sequence diagram is empty." };
  return { kind: "sequence", actors: [...actors.values()], steps };
}

export function parseDiagram(source: string): Diagram {
  const [header, ...lines] = statements(source);
  if (!header) return { kind: "unsupported", reason: "The diagram is empty." };
  if (/^(graph|flowchart)\b/i.test(header)) return parseFlow(lines, header);
  if (/^sequenceDiagram\b/.test(header)) return parseSequence(lines);
  return { kind: "unsupported", reason: `“${header.split(/\s/)[0]}” diagrams aren't drawn in Hermione yet.` };
}

// ------------------------------------------------------------------ layout

export type Box = { x: number; y: number; width: number; height: number };
export type FlowLayout = {
  width: number;
  height: number;
  nodes: (FlowNode & Box)[];
  edges: (FlowEdge & { path: string; labelAt: { x: number; y: number } | null })[];
};

/** Rough text width for the app's 13px UI font; wide enough that labels never touch their box. */
export const textWidth = (text: string, size = 13) => [...text].reduce((sum, char) => sum + (/[A-Z0-9MW@#%&]/.test(char) ? 0.68 : char === " " ? 0.3 : 0.56), 0) * size;

export function layoutFlow(chart: Flowchart): FlowLayout {
  const ids = chart.nodes.map((node) => node.id);
  const outgoing = new Map(ids.map((id) => [id, [] as string[]]));
  // Edges that close a loop are left out of the ranking, so cycles still lay out.
  const state = new Map<string, number>();
  const back = new Set<number>();
  const visit = (id: string) => {
    state.set(id, 1);
    chart.edges.forEach((edge, index) => {
      if (edge.from !== id) return;
      if (state.get(edge.to) === 1) back.add(index);
      else if (!state.get(edge.to)) visit(edge.to);
    });
    state.set(id, 2);
  };
  ids.forEach((id) => state.get(id) || visit(id));
  chart.edges.forEach((edge, index) => !back.has(index) && edge.from !== edge.to && outgoing.get(edge.from)!.push(edge.to));

  // Longest path from a start gives each node its row.
  const rank = new Map<string, number>(ids.map((id) => [id, 0]));
  const order = [...ids];
  for (let pass = 0; pass < ids.length; pass += 1) {
    let moved = false;
    for (const id of order) for (const to of outgoing.get(id)!) if (rank.get(to)! < rank.get(id)! + 1) (rank.set(to, rank.get(id)! + 1), (moved = true));
    if (!moved) break;
  }
  const rows: string[][] = [];
  for (const id of ids) (rows[rank.get(id)!] ??= []).push(id);

  // Two sweeps putting each node under the middle of what points at it.
  const incoming = new Map(ids.map((id) => [id, [] as string[]]));
  for (const [from, list] of outgoing) for (const to of list) incoming.get(to)!.push(from);
  const position = new Map<string, number>();
  rows.forEach((row) => row.forEach((id, index) => position.set(id, index)));
  for (let sweep = 0; sweep < 2; sweep += 1) {
    for (const row of rows.slice(1)) {
      const weight = (id: string) => {
        const parents = incoming.get(id)!;
        return parents.length ? parents.reduce((sum, parent) => sum + position.get(parent)!, 0) / parents.length : position.get(id)!;
      };
      row.sort((a, b) => weight(a) - weight(b));
      row.forEach((id, index) => position.set(id, index));
    }
  }

  const horizontal = chart.direction === "LR" || chart.direction === "RL";
  const size = new Map(
    chart.nodes.map((node) => {
      const text = textWidth(node.label);
      if (node.shape === "circle") {
        const d = Math.max(56, text + 24);
        return [node.id, { width: d, height: d }];
      }
      if (node.shape === "diamond") return [node.id, { width: Math.max(90, text * 1.4 + 30), height: Math.max(56, 40 + text * 0.15) }];
      return [node.id, { width: Math.max(72, text + 32), height: 40 }];
    }),
  );
  const crossGap = horizontal ? 24 : 32;
  const rankGap = horizontal ? 64 : 56;
  const rowCross = rows.map((row) => row.reduce((sum, id) => sum + (horizontal ? size.get(id)!.height : size.get(id)!.width), 0) + crossGap * (row.length - 1));
  const rowDepth = rows.map((row) => Math.max(...row.map((id) => (horizontal ? size.get(id)!.width : size.get(id)!.height))));
  const cross = Math.max(...rowCross);
  const boxes = new Map<string, Box>();
  let along = 0;
  rows.forEach((row, r) => {
    let at = (cross - rowCross[r]!) / 2;
    for (const id of row) {
      const { width, height } = size.get(id)!;
      const depth = rowDepth[r]!;
      const box = horizontal
        ? { x: along + (depth - width) / 2, y: at, width, height }
        : { x: at, y: along + (depth - height) / 2, width, height };
      boxes.set(id, box);
      at += (horizontal ? height : width) + crossGap;
    }
    along += rowDepth[r]! + rankGap;
  });
  const pad = 12;
  let width = (horizontal ? along - rankGap : cross) + pad * 2;
  let height = (horizontal ? cross : along - rankGap) + pad * 2;
  for (const box of boxes.values()) {
    box.x += pad;
    box.y += pad;
    if (chart.direction === "BT") box.y = height - box.y - box.height;
    if (chart.direction === "RL") box.x = width - box.x - box.width;
  }
  // Room for loops drawn beside the chart.
  if (chart.edges.some((_, index) => back.has(index))) horizontal ? (height += 30) : (width += 30);

  const centre = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const edges = chart.edges.map((edge, index) => {
    const a = boxes.get(edge.from)!;
    const b = boxes.get(edge.to)!;
    if (edge.from === edge.to) {
      const x = a.x + a.width;
      const y = a.y + a.height / 2;
      return { ...edge, path: `M ${x} ${y - 8} C ${x + 28} ${y - 26}, ${x + 28} ${y + 26}, ${x} ${y + 8}`, labelAt: edge.label ? { x: x + 30, y } : null };
    }
    const from = centre(a);
    const to = centre(b);
    let start: { x: number; y: number };
    let end: { x: number; y: number };
    let path: string;
    if (back.has(index)) {
      // Around the side, so a loop doesn't run through the boxes between.
      if (horizontal) {
        start = { x: from.x, y: a.y + a.height };
        end = { x: to.x, y: b.y + b.height };
        const low = Math.max(...[...boxes.values()].map((box) => box.y + box.height)) + 22;
        path = `M ${start.x} ${start.y} C ${start.x} ${low}, ${end.x} ${low}, ${end.x} ${end.y}`;
      } else {
        start = { x: a.x + a.width, y: from.y };
        end = { x: b.x + b.width, y: to.y };
        const side = Math.max(...[...boxes.values()].map((box) => box.x + box.width)) + 22;
        path = `M ${start.x} ${start.y} C ${side} ${start.y}, ${side} ${end.y}, ${end.x} ${end.y}`;
      }
    } else if (horizontal) {
      const forward = to.x >= from.x;
      start = { x: forward ? a.x + a.width : a.x, y: from.y };
      end = { x: forward ? b.x : b.x + b.width, y: to.y };
      const mid = (start.x + end.x) / 2;
      path = `M ${start.x} ${start.y} C ${mid} ${start.y}, ${mid} ${end.y}, ${end.x} ${end.y}`;
    } else {
      const down = to.y >= from.y;
      start = { x: from.x, y: down ? a.y + a.height : a.y };
      end = { x: to.x, y: down ? b.y : b.y + b.height };
      const mid = (start.y + end.y) / 2;
      path = `M ${start.x} ${start.y} C ${start.x} ${mid}, ${end.x} ${mid}, ${end.x} ${end.y}`;
    }
    return { ...edge, path, labelAt: edge.label ? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 } : null };
  });
  return { width, height, nodes: chart.nodes.map((node) => ({ ...node, ...boxes.get(node.id)! })), edges };
}

export type SequenceLayout = {
  width: number;
  height: number;
  actors: ({ id: string; label: string } & Box & { mid: number })[];
  rows: ({ y: number } & ((SequenceMessage & { x1: number; x2: number }) | (SequenceNote & Box)))[];
};

export function layoutSequence(diagram: Sequence): SequenceLayout {
  const widths = diagram.actors.map((actor) => Math.max(80, textWidth(actor.label) + 28));
  // Columns wide enough for the longest message between neighbours.
  const gaps = widths.map(() => 40);
  for (const step of diagram.steps) {
    if (step.kind !== "message" || step.from === step.to) continue;
    const a = diagram.actors.findIndex((actor) => actor.id === step.from);
    const b = diagram.actors.findIndex((actor) => actor.id === step.to);
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const need = textWidth(step.text, 12) + 24;
    const span = hi - lo;
    for (let i = lo; i < hi; i += 1) gaps[i] = Math.max(gaps[i]!, need / span - (widths[i]! + widths[i + 1]!) / 2 + 20);
  }
  const pad = 12;
  let x = pad;
  const actors = diagram.actors.map((actor, i) => {
    const box = { ...actor, x, y: pad, width: widths[i]!, height: 36, mid: x + widths[i]! / 2 };
    x += widths[i]! + gaps[i]!;
    return box;
  });
  const mid = new Map(actors.map((actor) => [actor.id, actor]));
  let y = pad + 36 + 28;
  let right = x - gaps[gaps.length - 1]! + pad;
  const rows: SequenceLayout["rows"] = diagram.steps.map((step) => {
    if (step.kind === "message") {
      const row = { ...step, y, x1: mid.get(step.from)!.mid, x2: mid.get(step.to)!.mid };
      if (step.from === step.to) right = Math.max(right, row.x1 + 40 + textWidth(step.text, 12) + pad);
      y += step.from === step.to ? 52 : 40;
      return row;
    }
    const covered = step.over.map((id) => mid.get(id)!);
    const width = Math.max(100, textWidth(step.text, 12) + 20);
    const lo = Math.min(...covered.map((actor) => actor.mid));
    const hi = Math.max(...covered.map((actor) => actor.mid));
    const left = step.side === "left" ? lo - width - 12 : step.side === "right" ? hi + 12 : (lo + hi) / 2 - Math.max(width, hi - lo + 40) / 2;
    const box = { ...step, y, x: Math.max(pad / 2, left), width: step.side === "over" ? Math.max(width, hi - lo + 40) : width, height: 30 };
    right = Math.max(right, box.x + box.width + pad);
    y += 44;
    return box;
  });
  return { width: right, height: y + 8, actors, rows };
}

/** A short spoken summary for screen readers. */
export function describeDiagram(diagram: Diagram): string {
  if (diagram.kind === "flow") {
    const names = diagram.nodes.slice(0, 6).map((node) => node.label).join(", ");
    return `Flowchart with ${diagram.nodes.length} ${diagram.nodes.length === 1 ? "step" : "steps"} and ${diagram.edges.length} ${diagram.edges.length === 1 ? "link" : "links"}: ${names}${diagram.nodes.length > 6 ? "…" : ""}`;
  }
  if (diagram.kind === "sequence") {
    const messages = diagram.steps.filter((step) => step.kind === "message").length;
    return `Sequence diagram between ${diagram.actors.map((actor) => actor.label).join(", ")}, ${messages} ${messages === 1 ? "message" : "messages"}`;
  }
  return "Diagram";
}
