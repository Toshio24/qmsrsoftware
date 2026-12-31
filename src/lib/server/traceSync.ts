// Turns the rows of a document's tables into records and trace links. A person
// sees the plan first; applying it recomputes it, so nothing stale is written.

import "server-only";
import type { JSONContent } from "@tiptap/core";
import { db } from "@/lib/server/db";
import { loadYDoc } from "@/lib/collab/store";
import { ydocToJSON, hasSuggestions } from "@/lib/editor/content";
import { catalogByKey } from "@/lib/ddf/catalog";
import { linkTypeFor, parseTables, type Row, type Skipped } from "@/lib/domain/traceSync";
import { getItemTypeConfig, deriveTitle } from "@/lib/domain/itemTypes";
import { formatFieldValue } from "@/lib/domain/formatField";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { createItem, createItemVersion, getCurrentVersionsForItems } from "@/lib/server/repository/items";
import { addTraceLink, removeTraceLink } from "@/lib/server/repository/links";
import { AuditAction, LinkStatus, type ItemType, type LinkType } from "@/generated/prisma/enums";

export type PlanEntry = {
  key: string;
  typeLabel: string;
  title: string;
  /** The record's number, once it has one. */
  code?: string;
  changed?: string[];
  note?: string;
};
export type PlanLink = { from: string; to: string };
export type SyncPlan = {
  create: PlanEntry[];
  update: PlanEntry[];
  unchanged: number;
  link: PlanLink[];
  unlink: PlanLink[];
  skipped: Skipped[];
  unknown: { key: string; ref: string }[];
  /** Built from this document before, but no longer in it. */
  gone: { key: string; code: string }[];
};

type Item = { id: string; humanCode: string; itemType: ItemType; status: string; currentVersionNo: number };
type Matched = Row & { item?: Item; sourceId?: string; linkIds: string[]; next?: Record<string, unknown> };
/** One end of a link: a record that exists, or a row about to become one. */
type End = { id: string } | { row: string };

async function readDocument(documentId: string): Promise<{ productId: string; content: JSONContent; catalogKey: string } | string> {
  const doc = await db.document.findUnique({
    where: { id: documentId },
    include: { rounds: { where: { outcome: { in: ["PENDING", "APPROVED"] } }, orderBy: { submittedAt: "desc" }, take: 1 } },
  });
  if (!doc) return "Document not found.";
  if (!doc.productId) return "Only a product's documents feed the trace matrix.";
  if (doc.status === "OBSOLETE") return "This document is obsolete.";
  const round = doc.status === "DRAFT" ? undefined : doc.rounds[0];
  const content = (round?.content as JSONContent | undefined) ?? ydocToJSON(await loadYDoc(documentId));
  if (hasSuggestions(content)) return "Accept or reject the suggested changes first.";
  return { productId: doc.productId, content, catalogKey: doc.catalogKey };
}

async function analyse(documentId: string) {
  const doc = await readDocument(documentId);
  if (typeof doc === "string") return doc;
  const { rows, skipped } = parseTables(doc.content, {
    validation: catalogByKey.get(doc.catalogKey)?.clause === "7.3.7",
  });

  const [items, sources] = await Promise.all([
    db.traceItem.findMany({ where: { productId: doc.productId } }),
    db.recordSource.findMany({
      where: { document: { productId: doc.productId } },
      orderBy: { createdAt: "asc" },
      include: { traceItem: true },
    }),
  ]);
  const own = new Map(sources.filter((s) => s.documentId === documentId).map((s) => [s.rowKey, s]));
  const byCode = new Map(items.map((i) => [i.humanCode.toUpperCase(), i]));

  const matched: Matched[] = [];
  for (const row of rows) {
    const source = own.get(row.key);
    // A row numbered like an existing record is that record.
    const item = source?.traceItem ?? byCode.get(row.key);
    if (item && item.itemType !== row.type) {
      skipped.push({ key: row.key, reason: `${item.humanCode} is a ${getItemTypeConfig(item.itemType).label}, not this kind of row.` });
    } else if (item?.status === "RETIRED") {
      skipped.push({ key: row.key, reason: `${item.humanCode} is retired.` });
    } else {
      matched.push({ ...row, item, sourceId: source?.id, linkIds: source?.linkIds ?? [] });
    }
  }

  const versions = await getCurrentVersionsForItems(matched.flatMap((r) => (r.item ? [r.item] : [])));
  const changedFields = new Map<string, string[]>();
  for (const row of matched) {
    if (!row.item) continue;
    const current = versions.get(row.item.id) ?? {};
    const config = getItemTypeConfig(row.type);
    const changed = config.fields
      .filter((f) => !f.computed && row.data[f.key] !== undefined)
      .filter((f) => formatFieldValue(f, row.data[f.key]) !== formatFieldValue(f, current[f.key]))
      .map((f) => f.label);
    if (changed.length) {
      changedFields.set(row.key, changed);
      const next: Record<string, unknown> = { ...current, ...row.data };
      for (const key of ["id", "traceItemId", "versionNumber", "createdById", "createdAt"]) delete next[key];
      row.next = next;
    }
  }

  // Resolve what each row points to: a row here, a row of another document, or a record number.
  const inDoc = new Map(matched.map((r) => [r.key, r]));
  const elsewhere = new Map(sources.filter((s) => s.documentId !== documentId).map((s) => [s.rowKey, s.traceItem]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const wanted: { row: Matched; source: End; target: End; type: LinkType; from: string; to: string }[] = [];
  const unknown: SyncPlan["unknown"] = [];
  for (const row of matched) {
    for (const ref of new Set(row.refs)) {
      const local = inDoc.get(ref);
      const other: Item | undefined = local ? undefined : (byCode.get(ref) ?? elsewhere.get(ref));
      if (local === row) continue;
      if (!local && (!other || other.status === "RETIRED")) {
        // Plain words in a Source column are not a broken reference.
        if (/\d/.test(ref)) unknown.push({ key: row.key, ref });
        continue;
      }
      const type = linkTypeFor(row.type, local?.type ?? other!.itemType);
      if (!type) continue;
      wanted.push({
        row,
        source: row.item ? { id: row.item.id } : { row: row.key },
        target: local ? (local.item ? { id: local.item.id } : { row: local.key }) : { id: other!.id },
        type,
        from: row.item?.humanCode ?? row.key,
        to: local ? (local.item?.humanCode ?? local.key) : other!.humanCode,
      });
    }
  }

  const live = await db.traceLink.findMany({
    where: { status: LinkStatus.ACTIVE, sourceItemId: { in: matched.flatMap((r) => (r.item ? [r.item.id] : [])) } },
  });
  const find = (w: (typeof wanted)[number]) =>
    "id" in w.source && "id" in w.target
      ? live.find((l) => l.sourceItemId === (w.source as { id: string }).id && l.targetItemId === (w.target as { id: string }).id && l.linkType === w.type)
      : undefined;
  const unlink = matched.flatMap((row) => {
    const keep = new Set(wanted.filter((w) => w.row === row).map((w) => find(w)?.id));
    return live
      .filter((l) => row.linkIds.includes(l.id) && !keep.has(l.id))
      .map((l) => ({ row, id: l.id, from: row.item!.humanCode, to: itemById.get(l.targetItemId)?.humanCode ?? "a record" }));
  });

  const gone = [...own.values()]
    .filter((s) => !rows.some((r) => r.key === s.rowKey) && !skipped.some((r) => r.key === s.rowKey) && s.traceItem.status !== "RETIRED")
    .map((s) => ({ key: s.rowKey, code: s.traceItem.humanCode }));

  const entry = (row: Matched): PlanEntry => ({
    key: row.key,
    typeLabel: getItemTypeConfig(row.type).label,
    title: deriveTitle(getItemTypeConfig(row.type), { ...row.defaults, ...row.data }),
    code: row.item?.humanCode,
    changed: changedFields.get(row.key),
    note: !row.item
      ? row.note
      : ["APPROVED", "EFFECTIVE"].includes(row.item.status) && row.next
        ? "Returns to Draft and needs signing again."
        : undefined,
  });
  const plan: SyncPlan = {
    create: matched.filter((r) => !r.item).map(entry),
    update: matched.filter((r) => r.next).map(entry),
    unchanged: matched.filter((r) => r.item && !r.next).length,
    link: wanted.filter((w) => !find(w)).map(({ from, to }) => ({ from, to })),
    unlink: unlink.map(({ from, to }) => ({ from, to })),
    skipped,
    unknown,
    gone,
  };
  return { doc, plan, matched, wanted, unlink, find };
}

export async function planSync(documentId: string): Promise<SyncPlan | string> {
  const result = await analyse(documentId);
  return typeof result === "string" ? result : result.plan;
}

export async function applySync(documentId: string, actor: Actor): Promise<SyncPlan | string> {
  const result = await analyse(documentId);
  if (typeof result === "string") return result;
  const { doc, plan, matched, wanted, unlink, find } = result;

  const ids = new Map(matched.flatMap((r) => (r.item ? [[r.key, r.item.id] as const] : [])));
  for (const row of matched) {
    if (!row.item) {
      // The source row is saved with the record, so two syncs can't make it twice.
      const created = await createItem(row.type, { ...row.defaults, ...row.data }, actor, [], null, doc.productId, [], (tx, traceItemId) =>
        tx.recordSource.create({ data: { documentId, rowKey: row.key, traceItemId } })
      );
      ids.set(row.key, created.id);
      continue;
    }
    if (row.next) {
      const saved = await createItemVersion(row.type, row.item.id, row.next, actor, row.item.currentVersionNo);
      if (saved.error) return `${row.item.humanCode}: ${saved.error}`;
    }
    if (!row.sourceId) {
      await db.recordSource.create({ data: { documentId, rowKey: row.key, traceItemId: row.item.id } });
    }
  }

  for (const link of unlink) await removeTraceLink(link.id, actor);

  const end = (e: End) => ("id" in e ? e.id : ids.get(e.row)!);
  for (const row of matched) {
    const made = new Set(row.linkIds.filter((id) => !unlink.some((u) => u.id === id)));
    for (const wish of wanted.filter((w) => w.row === row)) {
      if (find(wish)) continue;
      const [sourceItemId, targetItemId] = [end(wish.source), end(wish.target)];
      const added = await addTraceLink(sourceItemId, targetItemId, wish.type, actor);
      if (!added.success) continue;
      const link = await db.traceLink.findFirst({
        where: { sourceItemId, targetItemId, linkType: wish.type, status: LinkStatus.ACTIVE },
      });
      if (link) made.add(link.id);
    }
    await db.recordSource.update({
      where: { documentId_rowKey: { documentId, rowKey: row.key } },
      data: { linkIds: [...made] },
    });
  }

  await db.$transaction((tx) =>
    writeAuditLog(tx, {
      entityType: "Document",
      entityId: documentId,
      action: AuditAction.UPDATE,
      actor,
      afterState: {
        created: plan.create.length,
        updated: plan.update.length,
        linked: plan.link.length,
        unlinked: plan.unlink.length,
      },
      reasonForChange: "Synced tables to the trace matrix",
    })
  );
  return plan;
}
