// Block-aligned comparison of two revisions, for reviewing changes side by side.

import type { JSONContent } from "@tiptap/core";
import { diffArrays, diffWordsWithSpace } from "diff";

export type Row = { kind: "same" | "added" | "removed" | "changed" | "formatted"; before?: JSONContent; after?: JSONContent };

type Side = "diffRemoved" | "diffAdded";

const text = (node: JSONContent): string => node.text ?? (node.content ?? []).map(text).join(" ");
const isTextblock = (node: JSONContent) => !node.content || node.content.every((c) => c.type === "text" || c.type === "hardBreak");

/** Marks every character of a node as added or removed. */
function markAll(node: JSONContent, side: Side): JSONContent {
  if (node.type === "text") return { ...node, marks: [...(node.marks ?? []), { type: side }] };
  return node.content ? { ...node, content: node.content.map((c) => markAll(c, side)) } : node;
}

/** Marks the character ranges of a textblock that differ, keeping its formatting. */
function markRanges(node: JSONContent, ranges: [number, number][], side: Side): JSONContent {
  let at = 0;
  const content = (node.content ?? []).flatMap((child) => {
    if (child.type !== "text") return [child];
    const value = child.text!;
    const start = at;
    at += value.length;
    const cuts = new Set([0, value.length]);
    for (const [from, to] of ranges) {
      for (const edge of [from - start, to - start]) if (edge > 0 && edge < value.length) cuts.add(edge);
    }
    const sorted = [...cuts].sort((a, b) => a - b);
    return sorted.slice(0, -1).map((from, i) => {
      const changed = ranges.some(([a, b]) => start + from >= a && start + from < b);
      return {
        ...child,
        text: value.slice(from, sorted[i + 1]),
        marks: changed ? [...(child.marks ?? []), { type: side }] : child.marks,
      };
    });
  });
  return { ...node, content };
}

function diffTextblock(before: JSONContent, after: JSONContent): [JSONContent, JSONContent] {
  const plain = (n: JSONContent) => (n.content ?? []).map((c) => c.text ?? "").join("");
  const removed: [number, number][] = [];
  const added: [number, number][] = [];
  let a = 0;
  let b = 0;
  for (const part of diffWordsWithSpace(plain(before), plain(after))) {
    const length = part.value.length;
    if (part.removed) removed.push([a, (a += length)]);
    else if (part.added) added.push([b, (b += length)]);
    else {
      a += length;
      b += length;
    }
  }
  return [markRanges(before, removed, "diffRemoved"), markRanges(after, added, "diffAdded")];
}

/** Blank lines and the kind of space a browser typed are not changes to review. */
function tidy(nodes: JSONContent[]): JSONContent[] {
  return nodes
    .filter((n) => !(n.type === "paragraph" && !n.content?.length))
    .map((n) =>
      n.type === "text"
        ? { ...n, text: n.text!.replaceAll("\u00a0", " ") }
        : n.content && n.type !== "tableCell" && n.type !== "tableHeader"
          ? { ...n, content: tidy(n.content) }
          : n
    );
}

/** Lines up two lists of blocks; blocks that were edited are paired. */
export function compareBlocks(before: JSONContent[], after: JSONContent[]): Row[] {
  return alignBlocks(tidy(before), tidy(after));
}

function alignBlocks(before: JSONContent[], after: JSONContent[]): Row[] {
  const rows: Row[] = [];
  let removed: JSONContent[] = [];
  let added: JSONContent[] = [];
  const flush = () => {
    let next = 0;
    for (const old of removed) {
      // Pair with the first later block of the same type that shares words.
      const words = new Set(text(old).split(/\s+/).filter(Boolean));
      const match = added.findIndex((n, i) => {
        if (i < next || n.type !== old.type) return false;
        const other = text(n).split(/\s+/).filter(Boolean);
        return words.size === 0 || other.filter((w) => words.has(w)).length >= Math.min(words.size, other.length) * 0.3;
      });
      if (match < 0) {
        rows.push({ kind: "removed", before: markAll(old, "diffRemoved") });
        continue;
      }
      for (const n of added.slice(next, match)) rows.push({ kind: "added", after: markAll(n, "diffAdded") });
      rows.push(diffBlock(old, added[match]!));
      next = match + 1;
    }
    for (const n of added.slice(next)) rows.push({ kind: "added", after: markAll(n, "diffAdded") });
    removed = [];
    added = [];
  };

  for (const part of diffArrays(before, after, { comparator: (x, y) => JSON.stringify(x) === JSON.stringify(y) })) {
    if (part.removed) removed.push(...part.value);
    else if (part.added) added.push(...part.value);
    else {
      flush();
      rows.push(...part.value.map((n): Row => ({ kind: "same", before: n, after: n })));
    }
  }
  flush();
  return rows;
}

function diffBlock(before: JSONContent, after: JSONContent): Row {
  if (text(before) === text(after)) return { kind: "formatted", before, after };
  if (isTextblock(before) && isTextblock(after)) {
    const [a, b] = diffTextblock(before, after);
    return { kind: "changed", before: a, after: b };
  }
  const rows = alignBlocks(before.content ?? [], after.content ?? []);
  return {
    kind: "changed",
    before: { ...before, content: rows.flatMap((r) => r.before ?? []) },
    after: { ...after, content: rows.flatMap((r) => r.after ?? []) },
  };
}
