import assert from "node:assert/strict";
import test from "node:test";
import { describeDiagram, layoutFlow, layoutSequence, parseDiagram, type Flowchart, type Sequence } from "./diagram";

test("a flowchart: shapes, chained arrows, labels and &", () => {
  const chart = parseDiagram(`flowchart LR
    A[Idea] --> B{Worth it?}
    B -->|yes| C([Build]) --> D((Ship))
    B -- no --> E(Drop)
    C & D -.-> F[[Retro]]; F ==> A
    %% a comment
    classDef done fill:#0f0`) as Flowchart;
  assert.equal(chart.kind, "flow");
  assert.equal(chart.direction, "LR");
  assert.deepEqual(chart.nodes.map((n) => [n.id, n.label, n.shape]), [
    ["A", "Idea", "rect"], ["B", "Worth it?", "diamond"], ["C", "Build", "stadium"], ["D", "Ship", "circle"], ["E", "Drop", "round"], ["F", "Retro", "subroutine"],
  ]);
  assert.deepEqual(chart.edges.map((e) => `${e.from}${e.style === "dotted" ? "-." : e.style === "thick" ? "=" : "-"}${e.to}:${e.label}`), ["A-B:", "B-C:yes", "C-D:", "B-E:no", "C-.F:", "D-.F:", "F=A:"]);
});

test("a flowchart lays out with every box apart, loops included", () => {
  for (const dir of ["TD", "LR", "BT", "RL"]) {
    const chart = parseDiagram(`graph ${dir}\nA-->B\nB-->C\nA-->C\nC-->A\nC-->C`) as Flowchart;
    const layout = layoutFlow(chart);
    assert.equal(layout.nodes.length, 3);
    for (const a of layout.nodes) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= layout.width && a.y + a.height <= layout.height, `${dir}: ${a.id} inside`);
      for (const b of layout.nodes) if (a !== b) assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${dir}: ${a.id} and ${b.id} apart`);
    }
    assert.ok(layout.edges.every((edge) => edge.path.startsWith("M ") && !edge.path.includes("NaN")));
  }
});

test("a sequence diagram: participants, messages and notes", () => {
  const diagram = parseDiagram(`sequenceDiagram
    participant U as You
    actor S as Sync relay
    U->>S: Upload sealed change
    S-->>U: OK
    U-xS: Lost
    Note over U,S: Nothing readable
    loop every 5 s
    U->>U: Look for devices
    end`) as Sequence;
  assert.equal(diagram.kind, "sequence");
  assert.deepEqual(diagram.actors.map((a) => a.label), ["You", "Sync relay"]);
  assert.deepEqual(diagram.steps.map((s) => (s.kind === "message" ? `${s.from}>${s.to}:${s.arrow}${s.dashed ? "-" : ""}` : `note:${s.over}`)), ["U>S:filled", "S>U:filled-", "U>S:cross", "note:U,S", "U>U:filled"]);
  const layout = layoutSequence(diagram);
  assert.ok(layout.width > 200 && layout.height > 200);
  assert.ok(layout.actors[1]!.x > layout.actors[0]!.x + layout.actors[0]!.width);
  assert.match(describeDiagram(diagram), /You, Sync relay, 4 messages/);
});

test("other kinds and broken lines keep their text", () => {
  assert.equal(parseDiagram("pie title Pets\n\"Dogs\": 3").kind, "unsupported");
  assert.equal(parseDiagram("graph TD\nA --> ").kind, "unsupported");
  assert.equal(parseDiagram("").kind, "unsupported");
});
