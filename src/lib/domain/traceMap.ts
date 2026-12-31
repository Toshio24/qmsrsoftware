// The shape of the connected map, and the pure work of walking and laying it out.

export type MapNode = {
  id: string;
  kind: "record" | "document";
  code: string;
  title: string;
  /** Item type for records, "DOCUMENT" otherwise. */
  type: string;
  typeLabel: string;
  status: string;
  href: string;
  /** Why this record isn't covered yet. */
  missing: string[];
  detail: { label: string; value: string }[];
  signatures: string[];
};

export type MapEdge = {
  id: string;
  from: string;
  to: string;
  /** trace: record to record. source: document to the records it lists. doc: document to document. */
  kind: "trace" | "source" | "doc";
  label: string;
};

/**
 * Everything upstream and downstream of one dot, without wandering sideways to
 * its siblings. An edge reads "from traces to to", so `to` is upstream.
 */
export function chainOf(id: string, nodes: MapNode[], edges: MapEdge[]): Set<string> {
  const found = new Set([id]);
  const start = nodes.find((n) => n.id === id);
  if (start?.kind === "document") {
    for (const e of edges) if (e.from === id || e.to === id) found.add(e.from).add(e.to);
    return found;
  }
  const walk = (next: (e: MapEdge, at: string) => string | null) => {
    const queue = [id];
    const seen = new Set(queue);
    for (let at = queue.shift(); at; at = queue.shift()) {
      for (const e of edges) {
        if (e.kind !== "trace") continue;
        const other = next(e, at);
        if (other && !seen.has(other)) {
          seen.add(other);
          found.add(other);
          queue.push(other);
        }
      }
    }
  };
  walk((e, at) => (e.from === at ? e.to : null));
  walk((e, at) => (e.to === at ? e.from : null));
  // The documents the chain came from.
  for (const e of edges) if (e.kind === "source" && found.has(e.to)) found.add(e.from);
  return found;
}

/** Left to right through the design controls, so a chain reads like a sentence. */
const STAGE: Record<string, [number, number]> = {
  DOCUMENT: [0, -1.4],
  USER_NEED: [-2, 0],
  DESIGN_INPUT: [-1, 0],
  DESIGN_OUTPUT: [0.3, 0],
  VERIFICATION_TEST: [1.6, -0.4],
  VALIDATION_TEST: [1.8, 0.5],
  RISK_ITEM: [-0.8, 1.3],
  RISK_CONTROL: [0.5, 1.3],
};

/** A small force layout: dots push apart, lines pull together. Same input, same picture. */
export function layout(nodes: MapNode[], edges: MapEdge[]) {
  const spread = 120;
  const points = nodes.map((n, i) => {
    const [x, y] = STAGE[n.type] ?? [0, 2];
    const angle = i * 2.399963;
    return { id: n.id, x: x * 150 + Math.cos(angle) * 60, y: y * 110 + Math.sin(angle) * 60, anchorX: x * 150, anchorY: y * 110 };
  });
  const index = new Map(points.map((p, i) => [p.id, i]));
  const links = edges.flatMap((e) => {
    const a = index.get(e.from);
    const b = index.get(e.to);
    return a === undefined || b === undefined ? [] : [[points[a]!, points[b]!] as const];
  });
  const rounds = nodes.length > 400 ? 80 : 250;
  for (let round = 0; round < rounds; round++) {
    const heat = 1 - round / rounds;
    const move = points.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[i]!.x - points[j]!.x || 0.1;
        const dy = points[i]!.y - points[j]!.y || 0.1;
        const d2 = dx * dx + dy * dy;
        // Only near neighbours push, so unconnected dots can't drift far away.
        if (d2 > spread * spread * 4) continue;
        const force = (spread * spread) / d2;
        move[i]!.x += dx * force;
        move[i]!.y += dy * force;
        move[j]!.x -= dx * force;
        move[j]!.y -= dy * force;
      }
    }
    for (const [a, b] of links) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const pull = (Math.hypot(dx, dy) - spread) * 0.02;
      const length = Math.hypot(dx, dy) || 1;
      move[index.get(a.id)!]!.x += (dx / length) * pull;
      move[index.get(a.id)!]!.y += (dy / length) * pull;
      move[index.get(b.id)!]!.x -= (dx / length) * pull;
      move[index.get(b.id)!]!.y -= (dy / length) * pull;
    }
    points.forEach((p, i) => {
      const x = move[i]!.x + (p.anchorX - p.x) * 0.03;
      const y = move[i]!.y + (p.anchorY - p.y) * 0.03;
      const step = Math.min(1, (40 * heat) / (Math.hypot(x, y) || 1));
      p.x += x * step;
      p.y += y * step;
    });
  }
  return new Map(points.map((p) => [p.id, { x: p.x, y: p.y }]));
}
