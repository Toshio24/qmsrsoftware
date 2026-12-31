// Dates on the timeline are whole days, written "2027-03-31". Pure functions only.

export const LANES = ["Design", "Regulatory", "Quality", "Clinical", "Manufacturing", "Supply chain", "Launch"];

export type Span = { id: string; start: string; end: string; milestone: boolean };
export type Dependency = { id: string; fromId: string; toId: string };

export const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
export const dateOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

export function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const day = dayOf(value);
  return Number.isFinite(day) && dateOf(day) === value && value >= "2000-01-01" && value <= "2100-12-31";
}

/** The earliest day something may start after `before`. A milestone may fall on the day it ends. */
const earliestAfter = (before: Span, after: Span) => dayOf(before.end) + (after.milestone ? 0 : 1);

/**
 * After `changedId` has moved, slides everything that depends on it just far
 * enough to start after it, keeping each length. Returns only what moved.
 */
export function push(spans: Span[], dependencies: Dependency[], changedId: string): Span[] {
  const byId = new Map(spans.map((s) => [s.id, { ...s }]));
  const moved = new Map<string, Span>();
  const queue = [changedId];
  // Links can't form a loop, but never spin if the data says otherwise.
  for (let steps = 0; queue.length && steps < 10_000; steps++) {
    const before = byId.get(queue.shift()!);
    if (!before) continue;
    for (const d of dependencies) {
      if (d.fromId !== before.id) continue;
      const after = byId.get(d.toId);
      if (!after) continue;
      const late = earliestAfter(before, after) - dayOf(after.start);
      if (late <= 0) continue;
      after.start = dateOf(dayOf(after.start) + late);
      after.end = dateOf(dayOf(after.end) + late);
      moved.set(after.id, after);
      queue.push(after.id);
    }
  }
  return [...moved.values()];
}

/** True if linking from -> to would make something depend on itself. */
export function makesLoop(dependencies: Dependency[], fromId: string, toId: string): boolean {
  const queue = [toId];
  const seen = new Set<string>();
  for (let at = queue.shift(); at; at = queue.shift()) {
    if (at === fromId) return true;
    for (const d of dependencies) {
      if (d.fromId === at && !seen.has(d.toId)) {
        seen.add(d.toId);
        queue.push(d.toId);
      }
    }
  }
  return false;
}
