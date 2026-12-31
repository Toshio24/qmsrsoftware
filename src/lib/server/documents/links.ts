// Document-to-document traceability: "source traces to target".

import "server-only";
import { db } from "@/lib/server/db";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { AuditAction } from "@/generated/prisma/enums";
import type { Result } from "@/lib/server/signing";

export type TraceDocument = {
  id: string;
  code: string;
  title: string;
  status: string;
  revisionNumber: number;
  productId: string | null;
};
export type TraceLink = { id: string; sourceId: string; targetId: string };

const FIELDS = { id: true, code: true, title: true, status: true, revisionNumber: true, productId: true } as const;

/** A product's documents plus the company-wide ones, and the live links among them. */
export async function getDocumentTrace(productId: string | null) {
  const documents: TraceDocument[] = await db.document.findMany({
    where: { OR: [{ productId }, { productId: null }] },
    orderBy: { code: "asc" },
    select: FIELDS,
  });
  const ids = documents.map((d) => d.id);
  const links: TraceLink[] = await db.documentLink.findMany({
    where: { removedAt: null, sourceId: { in: ids }, targetId: { in: ids } },
    select: { id: true, sourceId: true, targetId: true },
  });
  return { documents, links };
}

export async function addDocumentLink(sourceId: string, targetId: string, actor: Actor): Promise<Result> {
  if (sourceId === targetId) return { success: false, error: "A document can't trace to itself." };
  return db.$transaction(async (tx) => {
    // One lock for both documents, so two people can't add the same pair at once.
    const pair = [sourceId, targetId].sort().join(":");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${pair}))`;
    const ends = await tx.document.findMany({ where: { id: { in: [sourceId, targetId] } }, select: FIELDS });
    const source = ends.find((d) => d.id === sourceId);
    const target = ends.find((d) => d.id === targetId);
    if (!source || !target) return { success: false, error: "Document not found." };
    if (source.productId && target.productId && source.productId !== target.productId) {
      return { success: false, error: "These documents belong to different products." };
    }
    const existing = await tx.documentLink.findFirst({
      where: {
        removedAt: null,
        OR: [
          { sourceId, targetId },
          { sourceId: targetId, targetId: sourceId },
        ],
      },
    });
    if (existing) return { success: false, error: `${source.code} and ${target.code} are already linked.` };

    await tx.documentLink.create({ data: { sourceId, targetId, createdById: actor.id } });
    for (const id of [sourceId, targetId]) {
      await writeAuditLog(tx, {
        entityType: "Document",
        entityId: id,
        action: AuditAction.LINK_ADD,
        actor,
        afterState: { from: source.code, to: target.code },
      });
    }
    return { success: true };
  });
}

export async function removeDocumentLink(linkId: string, actor: Actor): Promise<Result> {
  return db.$transaction(async (tx) => {
    const { count } = await tx.documentLink.updateMany({
      where: { id: linkId, removedAt: null },
      data: { removedAt: new Date(), removedById: actor.id },
    });
    if (!count) return { success: true };
    const link = await tx.documentLink.findUniqueOrThrow({
      where: { id: linkId },
      include: { source: true, target: true },
    });
    for (const id of [link.sourceId, link.targetId]) {
      await writeAuditLog(tx, {
        entityType: "Document",
        entityId: id,
        action: AuditAction.LINK_REMOVE,
        actor,
        beforeState: { from: link.source.code, to: link.target.code },
      });
    }
    return { success: true };
  });
}
