import "server-only";
import { db } from "@/lib/server/db";
import { getItemTypeConfig, PRODUCT_SCOPED_TYPES } from "@/lib/domain/itemTypes";
import { formatFieldValue } from "@/lib/domain/formatField";
import { formatDate } from "@/lib/domain/format";
import { statusLabel } from "@/lib/domain/statusRules";
import { gapRules } from "@/lib/domain/gapRules";
import { linkRules } from "@/lib/domain/linkRules";
import { revisionLabel } from "@/lib/ddf/catalog";
import type { MapEdge, MapNode } from "@/lib/domain/traceMap";
import { getCurrentVersionsForItems } from "./items";
import { computeCoverageGaps } from "./gaps";
import { LinkStatus, type ItemType } from "@/generated/prisma/enums";

/** One product's records, the documents they came from, and every connection among them. */
export async function getTraceMap(productId: string | null, alwaysType?: ItemType) {
  const [items, links, documentLinks, gaps] = await Promise.all([
    db.traceItem.findMany({
      where: { status: { not: "RETIRED" }, ...(productId ? { OR: [{ productId }, { productId: null }] } : {}) },
      orderBy: { humanCode: "asc" },
    }),
    db.traceLink.findMany({ where: { status: LinkStatus.ACTIVE } }),
    db.documentLink.findMany({ where: { removedAt: null } }),
    computeCoverageGaps(productId ?? undefined),
  ]);
  const byId = new Map(items.map((i) => [i.id, i]));
  const scoped = new Set(items.filter((i) => PRODUCT_SCOPED_TYPES.includes(i.itemType)).map((i) => i.id));
  const traces = links.filter((l) => byId.has(l.sourceItemId) && byId.has(l.targetItemId));
  // Company-wide records (CAPAs, suppliers, ...) appear only once they touch the product.
  const touching = new Set(traces.flatMap((l) => (scoped.has(l.sourceItemId) || scoped.has(l.targetItemId) ? [l.sourceItemId, l.targetItemId] : [])));
  const shown = items.filter((i) => scoped.has(i.id) || touching.has(i.id) || i.itemType === alwaysType);
  const shownIds = new Set(shown.map((i) => i.id));

  const [sources, documents, versions, signatures] = await Promise.all([
    db.recordSource.findMany({ where: { traceItemId: { in: [...shownIds] } } }),
    db.document.findMany({
      where: productId ? { OR: [{ productId }, { productId: null }] } : {},
      orderBy: { code: "asc" },
      include: { product: { select: { name: true } } },
    }),
    getCurrentVersionsForItems(shown),
    db.eSignature.findMany({
      where: { entityId: { in: [...shownIds] } },
      orderBy: { signedAt: "asc" },
      include: { signer: { select: { fullName: true } } },
    }),
  ]);

  const missing = new Map<string, string[]>();
  for (const gap of gaps) {
    for (const item of gap.gapItems) missing.set(item.id, [...(missing.get(item.id) ?? []), gap.rule.missing]);
  }

  const records: MapNode[] = shown.map((item) => {
    const config = getItemTypeConfig(item.itemType);
    const version = versions.get(item.id) ?? {};
    return {
      id: item.id,
      kind: "record",
      code: item.humanCode,
      title: item.title,
      type: item.itemType,
      typeLabel: config.label,
      status: statusLabel(item.status),
      href: `/items/${config.slug}/${item.id}`,
      missing: missing.get(item.id) ?? [],
      detail: config.fields
        .map((f) => ({ label: f.label, value: formatFieldValue(f, version[f.key]) }))
        .filter((f) => f.value !== "—"),
      signatures: signatures
        .filter((s) => s.entityId === item.id)
        .map((s) => `${s.signer.fullName}: ${statusLabel(s.meaning)}, ${formatDate(s.signedAt)}`),
    };
  });

  // Only documents that connect to something; the rest would just float.
  const documentIds = new Set(documents.map((d) => d.id));
  const linked = new Set([
    ...sources.map((s) => s.documentId),
    ...documentLinks.filter((l) => documentIds.has(l.sourceId) && documentIds.has(l.targetId)).flatMap((l) => [l.sourceId, l.targetId]),
  ]);
  const papers: MapNode[] = documents
    .filter((d) => d.status !== "OBSOLETE" && linked.has(d.id))
    .map((d) => ({
      id: d.id,
      kind: "document",
      code: d.code,
      title: d.title,
      type: "DOCUMENT",
      typeLabel: "Document",
      status: statusLabel(d.status),
      href: `/documents/${d.id}`,
      missing: [],
      detail: [
        { label: "Revision", value: revisionLabel(d.revisionNumber) },
        { label: "Belongs to", value: d.product?.name ?? "Company" },
      ],
      signatures: [],
    }));
  const paperIds = new Set(papers.map((p) => p.id));

  const edges: MapEdge[] = [
    ...traces
      .filter((l) => shownIds.has(l.sourceItemId) && shownIds.has(l.targetItemId))
      .map((l) => ({
        id: l.id,
        from: l.sourceItemId,
        to: l.targetItemId,
        kind: "trace" as const,
        label: linkRules.find((r) => r.linkType === l.linkType)?.label ?? statusLabel(l.linkType),
      })),
    ...sources
      .filter((s) => paperIds.has(s.documentId))
      .map((s) => ({ id: s.id, from: s.documentId, to: s.traceItemId, kind: "source" as const, label: "lists" })),
    ...documentLinks
      .filter((l) => paperIds.has(l.sourceId) && paperIds.has(l.targetId))
      .map((l) => ({ id: l.id, from: l.sourceId, to: l.targetId, kind: "doc" as const, label: "traces to" })),
  ];

  // Gap rules only make sense for records the rules cover.
  const checked = new Set(gapRules.map((r) => r.itemType as string));
  return { nodes: [...records, ...papers], edges, checked: records.filter((r) => checked.has(r.type)).length };
}
