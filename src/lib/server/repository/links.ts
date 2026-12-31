import "server-only";
import { db } from "@/lib/server/db";
import { AuditAction, LinkStatus, LinkType } from "@/generated/prisma/enums";
import { isValidLink } from "@/lib/domain/linkRules";
import { isProductScopedType } from "@/lib/domain/itemTypes";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { unusableReason } from "./usable";

export type AddLinkResult =
  | { success: true }
  | { success: false; error: string };

export async function addTraceLink(
  sourceItemId: string,
  targetItemId: string,
  linkType: LinkType,
  actor: Actor
): Promise<AddLinkResult> {
  if (sourceItemId === targetItemId) {
    return { success: false, error: "An item can't be linked to itself." };
  }

  const [sourceItem, targetItem] = await Promise.all([
    db.traceItem.findUnique({ where: { id: sourceItemId } }),
    db.traceItem.findUnique({ where: { id: targetItemId } }),
  ]);
  if (!sourceItem || !targetItem) {
    return { success: false, error: "Item not found." };
  }
  if (!isValidLink(linkType, sourceItem.itemType, targetItem.itemType)) {
    return { success: false, error: "That relationship isn't valid between these item types." };
  }
  if (
    isProductScopedType(sourceItem.itemType) &&
    isProductScopedType(targetItem.itemType) &&
    sourceItem.productId !== targetItem.productId
  ) {
    return { success: false, error: "These items belong to different products and can't be linked." };
  }

  const unusable = (await unusableReason(sourceItemId)) ?? (await unusableReason(targetItemId));
  if (unusable) return { success: false, error: unusable };

  const added = await db.$transaction(async (tx) => {
    // So the same link can't be added twice at once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${sourceItemId}:${targetItemId}:${linkType}`}))`;
    const existing = await tx.traceLink.findFirst({
      where: { sourceItemId, targetItemId, linkType, status: LinkStatus.ACTIVE },
    });
    if (existing) return false;

    const created = await tx.traceLink.create({
      data: { sourceItemId, targetItemId, linkType, createdById: actor.id },
    });

    await writeAuditLog(tx, {
      entityType: "TraceLink",
      entityId: created.id,
      action: AuditAction.LINK_ADD,
      actor,
      afterState: { sourceItemId, targetItemId, linkType },
    });
    return true;
  });

  return added ? { success: true } : { success: false, error: "This link already exists." };
}

export async function removeTraceLink(linkId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const before = await tx.traceLink.findUniqueOrThrow({ where: { id: linkId } });

    const removed = await tx.traceLink.updateMany({
      where: { id: linkId, status: LinkStatus.ACTIVE },
      data: { status: LinkStatus.REMOVED, removedById: actor.id, removedAt: new Date() },
    });
    if (removed.count === 0) return;

    await writeAuditLog(tx, {
      entityType: "TraceLink",
      entityId: linkId,
      action: AuditAction.LINK_REMOVE,
      actor,
      beforeState: {
        status: before.status,
        sourceItemId: before.sourceItemId,
        targetItemId: before.targetItemId,
        linkType: before.linkType,
      },
      afterState: { status: LinkStatus.REMOVED },
    });
  });
}

export async function getLinksForItem(traceItemId: string) {
  const links = await db.traceLink.findMany({
    where: {
      status: LinkStatus.ACTIVE,
      OR: [{ sourceItemId: traceItemId }, { targetItemId: traceItemId }],
    },
    include: { sourceItem: true, targetItem: true },
    orderBy: { createdAt: "desc" },
  });

  return links.map((link) => ({
    ...link,
    direction: (link.sourceItemId === traceItemId ? "outgoing" : "incoming") as
      | "outgoing"
      | "incoming",
    otherItem: link.sourceItemId === traceItemId ? link.targetItem : link.sourceItem,
  }));
}

export async function getAllActiveLinks() {
  return db.traceLink.findMany({
    where: { status: LinkStatus.ACTIVE },
    include: { sourceItem: true, targetItem: true },
  });
}
