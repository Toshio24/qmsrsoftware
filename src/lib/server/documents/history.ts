// Who changed what, rebuilt from the update log. Each logged update belongs to
// exactly one authenticated user, so replaying them attributes every change.

import "server-only";
import * as Y from "yjs";
import { db } from "@/lib/server/db";

export type BlockChange = { before: string; after: string };

export type HistoryEntry = {
  userId: string;
  userName: string;
  startedAt: Date;
  endedAt: Date;
  /** Last update of this session; view or restore the document as of here. */
  updateId: string;
  created: boolean;
  changes: BlockChange[];
};

const SESSION_GAP_MS = 10 * 60_000;

type YNode = Y.XmlElement | Y.XmlText;

type Delta = { insert?: unknown; attributes?: Record<string, unknown> }[];

/** Says so when text is only a suggestion, so the history never reads it as agreed. */
function labelled(text: string, marks: string[]) {
  const clean = text.replaceAll("\u200B", "");
  if (marks.some((m) => m.startsWith("deletion"))) return `[suggested removal: ${clean}]`;
  if (marks.some((m) => m.startsWith("insertion"))) return `[suggested addition: ${clean}]`;
  return clean;
}

/** Plain text of a block, plus a signature that also changes with formatting. */
function describe(node: YNode): { text: string; signature: string } {
  if (node instanceof Y.XmlText) {
    const delta = node.toDelta() as Delta;
    return {
      text: delta
        .map((d) => (typeof d.insert === "string" ? labelled(d.insert, Object.keys(d.attributes ?? {})) : ""))
        .join(""),
      signature: JSON.stringify(delta),
    };
  }
  const children = node.toArray().map((c) => describe(c as YNode));
  const separator = node.nodeName === "tableRow" ? " | " : node.nodeName === "table" ? "\n" : "";
  let text = children.map((c) => c.text).join(separator);
  if (node.nodeName === "image") text = "[image]";
  if (node.nodeName === "pageBreak") text = "[page break]";
  const attributes = node.getAttributes() as Record<string, unknown>;
  const nodeMarks = (attributes.nodeMarks ?? []) as { type: string }[];
  if (nodeMarks.length) text = labelled(text, nodeMarks.map((m) => m.type));
  return {
    text,
    signature: `${node.nodeName}${JSON.stringify(attributes)}[${children.map((c) => c.signature).join(",")}]`,
  };
}

export async function getHistory(documentId: string): Promise<HistoryEntry[]> {
  const rows = await db.documentUpdate.findMany({
    where: { documentId },
    orderBy: { id: "asc" },
    include: { user: { select: { fullName: true } } },
  });

  const ydoc = new Y.Doc();
  const fragment = ydoc.getXmlFragment("default");
  const cache = new Map<YNode, { text: string; signature: string }>();
  const touched = new Set<YNode>();
  fragment.observeDeep((events) => {
    for (const event of events) {
      let node = event.target as unknown as YNode | Y.XmlFragment;
      if (node === fragment) continue;
      while (node.parent && node.parent !== fragment) node = node.parent as YNode;
      touched.add(node as YNode);
    }
  });

  const entries: (HistoryEntry & { byBlock: Map<YNode, BlockChange & { signature: string }> })[] = [];
  const openByUser = new Map<string, (typeof entries)[number]>();

  rows.forEach((row, index) => {
    const previous = new Set(cache.keys());
    touched.clear();
    Y.applyUpdate(ydoc, row.data);
    const current = fragment.toArray() as YNode[];

    let entry = openByUser.get(row.userId);
    if (!entry || row.createdAt.getTime() - entry.endedAt.getTime() > SESSION_GAP_MS) {
      entry = {
        userId: row.userId,
        userName: row.user.fullName,
        startedAt: row.createdAt,
        endedAt: row.createdAt,
        updateId: row.id.toString(),
        created: index === 0,
        changes: [],
        byBlock: new Map(),
      };
      entries.push(entry);
      // Creation stands alone, so the author's own first edits are listed separately.
      if (index > 0) openByUser.set(row.userId, entry);
    }
    entry.endedAt = row.createdAt;
    entry.updateId = row.id.toString();

    const record = (node: YNode, before: string, after: string, signature: string) => {
      const last = entry!.byBlock.get(node);
      // Extend this user's edit unless someone else changed the block in between.
      if (last && last.after === before) {
        last.after = after;
        last.signature = signature;
        return;
      }
      const change = { before, after, signature };
      entry!.byBlock.set(node, change);
      entry!.changes.push(change);
    };

    const alive = new Set(current);
    for (const node of previous) {
      if (alive.has(node)) continue;
      record(node, cache.get(node)!.text, "", "");
      cache.delete(node);
    }
    for (const node of current) {
      const known = cache.get(node);
      if (known && !touched.has(node)) continue;
      const next = describe(node);
      cache.set(node, next);
      if (index === 0 || (known && known.signature === next.signature)) continue;
      record(node, known?.text ?? "", next.text, next.signature);
    }
  });

  return entries
    .map(({ userId, userName, startedAt, endedAt, updateId, created, changes }) => ({
      userId,
      userName,
      startedAt,
      endedAt,
      updateId,
      created,
      changes: changes
        .filter((c) => c.before || c.after)
        .map((c) => ({ before: c.before, after: c.after })),
    }))
    .reverse();
}
