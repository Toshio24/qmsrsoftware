import "server-only";
import { db } from "@/lib/server/db";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { AuditAction, ItemStatus, ItemType, LinkStatus, LinkType, SupplierApprovalStatus, SupplierAuditType } from "@/generated/prisma/enums";
import { createItem, getItemWithCurrentVersion, listItemsWithCurrentVersion } from "@/lib/server/repository/items";
import { isRetired } from "@/lib/server/repository/usable";
import { SUPPLIER_CATALOG } from "@/lib/ddf/catalog";
import { emptyEvaluation, type Evaluation, type VendorKind } from "@/lib/domain/vendors";

export type Vendor = {
  id: string;
  code: string;
  name: string;
  approval: SupplierApprovalStatus;
  retired: boolean;
  version: number;
  evaluation: Evaluation;
  audits: { id: string; code: string; date: string; score: number | null; gaps: boolean }[];
  lastContact: string | null;
};

/** Audits are supplier-audit records linked to the supplier, in either direction. */
async function auditsBySupplier(ids: string[]) {
  const links = await db.traceLink.findMany({
    where: {
      status: LinkStatus.ACTIVE,
      OR: [
        { targetItemId: { in: ids }, sourceItem: { itemType: ItemType.SUPPLIER_AUDIT, status: { not: ItemStatus.RETIRED } } },
        { sourceItemId: { in: ids }, targetItem: { itemType: ItemType.SUPPLIER_AUDIT, status: { not: ItemStatus.RETIRED } } },
      ],
    },
    include: { sourceItem: true, targetItem: true },
  });
  const pairs = links.map((l) =>
    l.sourceItem.itemType === ItemType.SUPPLIER_AUDIT
      ? { supplier: l.targetItemId, audit: l.sourceItem }
      : { supplier: l.sourceItemId, audit: l.targetItem }
  );
  const versions = await db.supplierAuditVersion.findMany({
    where: { traceItemId: { in: pairs.map((p) => p.audit.id) } },
  });
  const result = new Map<string, Vendor["audits"]>();
  for (const { supplier, audit } of pairs) {
    const current = versions.find((v) => v.traceItemId === audit.id && v.versionNumber === audit.currentVersionNo);
    const list = result.get(supplier) ?? [];
    if (current && !list.some((a) => a.id === audit.id)) {
      list.push({ id: audit.id, code: audit.humanCode, date: current.auditDate.toISOString().slice(0, 10), score: current.score, gaps: current.correctiveActionRequired });
    }
    result.set(supplier, list);
  }
  return result;
}

export async function listVendors(id?: string): Promise<Vendor[]> {
  const rows = id
    ? [await getItemWithCurrentVersion(ItemType.SUPPLIER, id)].filter((r) => r !== null)
    : await listItemsWithCurrentVersion(ItemType.SUPPLIER);
  const ids = rows.map((r) => r.item.id);
  const [saved, audits, contacts] = await Promise.all([
    db.vendorEvaluation.findMany({ where: { traceItemId: { in: ids } }, orderBy: { versionNumber: "asc" } }),
    auditsBySupplier(ids),
    db.vendorContact.findMany({ where: { traceItemId: { in: ids } }, orderBy: { date: "asc" }, select: { traceItemId: true, date: true } }),
  ]);
  const lastContact = new Map(contacts.map((c) => [c.traceItemId, c.date.toISOString().slice(0, 10)]));
  const latest = new Map(saved.map((e) => [e.traceItemId, e]));
  return rows
    .map(({ item, version }) => {
      const evaluation = (latest.get(item.id)?.data as Evaluation | undefined) ?? emptyEvaluation("OTHER");
      // Contacts typed on the supplier record show until the tracker has its own.
      const fromRecord = { contactName: version?.contactName, email: version?.contactEmail };
      const answers = { ...evaluation.answers };
      for (const [key, value] of Object.entries(fromRecord)) if (!answers[key] && value) answers[key] = String(value);
      return {
      id: item.id,
      code: item.humanCode,
      name: item.title,
      approval: (version?.approvalStatus as SupplierApprovalStatus) ?? SupplierApprovalStatus.PENDING,
      retired: item.status === ItemStatus.RETIRED,
      version: latest.get(item.id)?.versionNumber ?? 0,
      evaluation: { ...evaluation, answers },
      audits: audits.get(item.id) ?? [],
      lastContact: lastContact.get(item.id) ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function evaluationHistory(traceItemId: string) {
  return db.vendorEvaluation.findMany({
    where: { traceItemId },
    orderBy: { versionNumber: "desc" },
    select: { versionNumber: true, createdAt: true, createdBy: { select: { fullName: true } } },
  });
}

/** The supplier-control documents: the company procedure and each vendor's own. */
export function supplierDocuments(traceItemId?: string) {
  return db.document.findMany({
    where: {
      catalogKey: { in: SUPPLIER_CATALOG.map((e) => e.key) },
      ...(traceItemId ? { traceItemId } : {}),
    },
    orderBy: { code: "asc" },
    select: { id: true, code: true, title: true, status: true, catalogKey: true },
  });
}

export function contactLog(traceItemId: string) {
  return db.vendorContact.findMany({
    where: { traceItemId },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    include: { createdBy: { select: { fullName: true } } },
  });
}

export async function addContact(
  traceItemId: string,
  contact: { date: Date; method: string; summary: string },
  actor: Actor
): Promise<{ error?: string }> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM trace_items WHERE id = ${traceItemId} FOR UPDATE`;
    const item = await tx.traceItem.findUnique({ where: { id: traceItemId } });
    if (item?.itemType !== ItemType.SUPPLIER) return { error: "Vendor not found." };
    if (await isRetired(tx, traceItemId)) return { error: "This vendor is retired and can't be changed." };
    await tx.vendorContact.create({ data: { traceItemId, ...contact, createdById: actor.id } });
    await writeAuditLog(tx, {
      entityType: "TraceItem",
      entityId: traceItemId,
      action: AuditAction.COMMENT,
      actor,
      afterState: { contact },
    });
    return {};
  });
}

export async function addVendor(name: string, kind: VendorKind, answers: Record<string, string>, actor: Actor) {
  return createItem(
    ItemType.SUPPLIER,
    { name, approvalStatus: SupplierApprovalStatus.PENDING },
    actor,
    [],
    null,
    null,
    [],
    (tx, traceItemId) =>
      tx.vendorEvaluation.create({
        data: { traceItemId, versionNumber: 1, data: { ...emptyEvaluation(kind), answers }, createdById: actor.id },
      })
  );
}

/** A supplier audit record, linked to the vendor in the same step. */
export async function addAudit(
  supplierId: string,
  audit: { auditDate: Date; auditType: SupplierAuditType; findingsSummary: string; score: number; correctiveActionRequired: boolean },
  actor: Actor
) {
  return createItem(ItemType.SUPPLIER_AUDIT, audit, actor, [], null, null, [], async (tx, traceItemId) => {
    await tx.traceLink.create({
      data: { sourceItemId: traceItemId, targetItemId: supplierId, linkType: LinkType.REFERENCES, createdById: actor.id },
    });
    await writeAuditLog(tx, {
      entityType: "TraceItem",
      entityId: traceItemId,
      action: AuditAction.LINK_ADD,
      actor,
      afterState: { linkType: LinkType.REFERENCES, targetItemId: supplierId },
    });
  });
}

export async function saveEvaluation(
  traceItemId: string,
  evaluation: Evaluation,
  baseVersion: number,
  actor: Actor
): Promise<{ error?: string }> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM trace_items WHERE id = ${traceItemId} FOR UPDATE`;
    const item = await tx.traceItem.findUnique({ where: { id: traceItemId } });
    if (item?.itemType !== ItemType.SUPPLIER) return { error: "Vendor not found." };
    if (await isRetired(tx, traceItemId)) return { error: "This vendor is retired and can't be changed." };
    const last = await tx.vendorEvaluation.findFirst({ where: { traceItemId }, orderBy: { versionNumber: "desc" } });
    if ((last?.versionNumber ?? 0) !== baseVersion) {
      return { error: "Someone else saved this vendor while you were editing. Copy your changes, then reload." };
    }
    await tx.vendorEvaluation.create({
      data: { traceItemId, versionNumber: baseVersion + 1, data: evaluation, createdById: actor.id },
    });
    await writeAuditLog(tx, {
      entityType: "TraceItem",
      entityId: traceItemId,
      action: AuditAction.UPDATE,
      actor,
      beforeState: last ? { evaluation: last.data } : undefined,
      afterState: { evaluation },
    });
    return {};
  });
}
