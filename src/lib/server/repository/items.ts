import "server-only";
import { db } from "@/lib/server/db";
import { ItemType, ItemStatus, AuditAction } from "@/generated/prisma/enums";
import { getItemTypeConfig, deriveTitle } from "@/lib/domain/itemTypes";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { manualStatusChoices } from "@/lib/domain/statusRules";
import { createAttachmentInTx } from "./attachments";
import { createCustomFieldInTx } from "./customFields";

type TxClient = Parameters<Parameters<typeof db.$transaction>[0]>[0];
type DbOrTx = typeof db | TxClient;

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
type VersionDelegate = { create: Function; findMany: Function };

/**
 * Generic dispatch table: one entry per ItemType naming the exact Prisma
 * model to use for a given client (either the module-level `db` or a
 * `$transaction` callback's `tx`). This is intentionally an explicit map
 * (not `client[someString]`) so every case is a real, checked reference to
 * a generated model — the `data` payload itself is a loosely-typed record
 * because it was already validated against the type's Zod schema (see
 * lib/domain/itemForm.ts) before it gets here.
 */
const versionDelegateByType: Record<ItemType, (client: DbOrTx) => VersionDelegate> = {
  USER_NEED: (client) => client.userNeedVersion,
  DESIGN_INPUT: (client) => client.designInputVersion,
  DESIGN_OUTPUT: (client) => client.designOutputVersion,
  RISK_ITEM: (client) => client.riskItemVersion,
  RISK_CONTROL: (client) => client.riskControlVersion,
  VERIFICATION_TEST: (client) => client.verificationTestVersion,
  VALIDATION_TEST: (client) => client.validationTestVersion,
  SUPPLIER: (client) => client.supplierVersion,
  SUPPLIER_AUDIT: (client) => client.supplierAuditVersion,
  CAPA: (client) => client.capaVersion,
  NONCONFORMANCE: (client) => client.nonconformanceVersion,
  COMPLAINT: (client) => client.complaintVersion,
  INTERNAL_AUDIT: (client) => client.internalAuditVersion,
  MANAGEMENT_REVIEW: (client) => client.managementReviewVersion,
  TRAINING_RECORD: (client) => client.trainingRecordVersion,
  EQUIPMENT: (client) => client.equipmentVersion,
};

function delegateFor(type: ItemType, client: DbOrTx = db): VersionDelegate {
  return versionDelegateByType[type](client) as unknown as VersionDelegate;
}

export type VersionRow = {
  id: string;
  traceItemId: string;
  versionNumber: number;
  createdById: string;
  createdAt: Date;
  [key: string]: unknown;
};

/** Strips DB/audit metadata off a version row, leaving just domain fields. */
export function toPlainVersionData(version: VersionRow): Record<string, unknown> {
  const { id, traceItemId, versionNumber, createdById, createdAt, createdBy, ...rest } =
    version as VersionRow & { createdBy?: unknown };
  void id;
  void traceItemId;
  void versionNumber;
  void createdById;
  void createdAt;
  void createdBy;
  return rest;
}

const DESIGN_INPUT_CODE_PATTERN = /^DI-(\d+)\.(\d+)$/;

/**
 * Design Input only: "DI-<categoryNumber>.<itemNumber>" instead of the flat
 * per-type counter — categoryNumber is assigned in order of first use of
 * that category name (uncategorized items share one "Uncategorized"
 * bucket). itemNumber is the smallest number not currently occupied in
 * DesignInputCodeSlot for that category — retiring an item frees its slot
 * (see updateItemStatus), so numbers get reused rather than climbing
 * forever. Returns the code plus the slot to occupy once the item exists.
 */
async function nextDesignInputCode(
  tx: TxClient,
  category: unknown
): Promise<{ humanCode: string; categoryNumber: number; itemNumber: number }> {
  const categoryName = (typeof category === "string" ? category.trim() : "") || "Uncategorized";

  let categorySeq = await tx.categorySequence.findUnique({
    where: { itemType_categoryName: { itemType: ItemType.DESIGN_INPUT, categoryName } },
  });
  if (!categorySeq) {
    const categoryCount = await tx.categorySequence.count({
      where: { itemType: ItemType.DESIGN_INPUT },
    });
    categorySeq = await tx.categorySequence.create({
      data: { itemType: ItemType.DESIGN_INPUT, categoryName, categoryNumber: categoryCount + 1 },
    });
  }
  const { categoryNumber } = categorySeq;

  const occupiedSlots = await tx.designInputCodeSlot.findMany({
    where: { categoryNumber },
    select: { itemNumber: true },
  });
  const occupied = new Set(occupiedSlots.map((s) => s.itemNumber));
  let itemNumber = 1;
  while (occupied.has(itemNumber)) itemNumber++;

  return { humanCode: `DI-${categoryNumber}.${itemNumber}`, categoryNumber, itemNumber };
}

export async function createItem(
  type: ItemType,
  data: Record<string, unknown>,
  actor: Actor,
  attachments: { name: string; url: string }[] = [],
  folderId: string | null = null,
  productId: string | null = null,
  customFields: { label: string; value: string }[] = [],
  /** Anything that must be saved with the record or not at all. */
  alongside?: (tx: TxClient, traceItemId: string) => Promise<unknown>
) {
  const config = getItemTypeConfig(type);
  const title = deriveTitle(config, data);

  return db.$transaction(async (tx) => {
    // One creator at a time, so two people can't be handed the same number.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('item-code'))`;
    let humanCode: string;
    let designInputSlot: { categoryNumber: number; itemNumber: number } | null = null;

    if (type === ItemType.DESIGN_INPUT) {
      const next = await nextDesignInputCode(tx, data.category);
      humanCode = next.humanCode;
      designInputSlot = { categoryNumber: next.categoryNumber, itemNumber: next.itemNumber };
    } else {
      const seq = await tx.itemSequence.upsert({
        where: { itemType: type },
        create: { itemType: type, lastNumber: 1 },
        update: { lastNumber: { increment: 1 } },
      });
      humanCode = `${config.codePrefix}-${String(seq.lastNumber).padStart(3, "0")}`;
    }

    const traceItem = await tx.traceItem.create({
      data: { itemType: type, humanCode, title, createdById: actor.id, folderId, productId },
    });

    if (designInputSlot) {
      await tx.designInputCodeSlot.create({
        data: { ...designInputSlot, traceItemId: traceItem.id },
      });
    }

    await delegateFor(type, tx).create({
      data: { traceItemId: traceItem.id, versionNumber: 1, createdById: actor.id, ...data },
    });

    await writeAuditLog(tx, {
      entityType: type,
      entityId: traceItem.id,
      action: AuditAction.CREATE,
      actor,
      afterState: { humanCode, title, versionNumber: 1, ...data },
    });

    for (const attachment of attachments) {
      await createAttachmentInTx(tx, traceItem.id, attachment.name, attachment.url, actor);
    }

    for (const field of customFields) {
      await createCustomFieldInTx(tx, traceItem.id, field.label, field.value, actor);
    }

    await alongside?.(tx, traceItem.id);

    return traceItem;
  });
}

export async function createItemVersion(
  type: ItemType,
  traceItemId: string,
  data: Record<string, unknown>,
  actor: Actor,
  /** The version the editor started from, so a newer one is never overwritten. */
  baseVersionNo: number
) {
  const config = getItemTypeConfig(type);

  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM trace_items WHERE id = ${traceItemId} FOR UPDATE`;
    const traceItem = await tx.traceItem.findUniqueOrThrow({ where: { id: traceItemId } });
    if (traceItem.itemType !== type) return { error: "Item not found." };
    if (traceItem.status === ItemStatus.RETIRED) return { error: "This record is retired and can't be edited." };
    if (traceItem.currentVersionNo !== baseVersionNo) {
      return {
        error: `Someone saved version ${traceItem.currentVersionNo} while you were editing. Copy your changes, then reload to edit the latest version.`,
      };
    }
    const nextVersionNumber = traceItem.currentVersionNo + 1;
    const title = deriveTitle(config, data);

    const previousVersions = (await delegateFor(type, tx).findMany({
      where: { traceItemId, versionNumber: traceItem.currentVersionNo },
    })) as VersionRow[];
    const previousVersion = previousVersions[0];

    await delegateFor(type, tx).create({
      data: {
        traceItemId,
        versionNumber: nextVersionNumber,
        createdById: actor.id,
        ...data,
      },
    });

    await tx.traceItem.update({
      where: { id: traceItemId },
      data: {
        currentVersionNo: nextVersionNumber,
        title,
        // Signatures belong to the version signed; an edited record needs new ones.
        ...(["APPROVED", "EFFECTIVE", "REJECTED"].includes(traceItem.status)
          ? { status: ItemStatus.DRAFT }
          : {}),
      },
    });

    await writeAuditLog(tx, {
      entityType: type,
      entityId: traceItemId,
      action: AuditAction.UPDATE,
      actor,
      beforeState: previousVersion ? toPlainVersionData(previousVersion) : undefined,
      afterState: { versionNumber: nextVersionNumber, ...data },
      reasonForChange: `Created version ${nextVersionNumber}`,
    });

    return { error: undefined };
  });
}

/**
 * `folderId`: omit to return every item of the type regardless of folder
 * (used by Board/Grid views, which ignore folders); pass `null` for only
 * unfiled/root items; pass a folder id for only that folder's direct items.
 *
 * RETIRED items are excluded by default — they're kept for the audit trail
 * but shouldn't clutter the active lists; pass `includeRetired: true` to
 * show them (e.g. an explicit "show retired" toggle).
 */
export async function listItemsWithCurrentVersion(
  type: ItemType,
  folderId?: string | null,
  { includeRetired = false, productId }: { includeRetired?: boolean; productId?: string | null } = {}
) {
  const items = await db.traceItem.findMany({
    where: {
      itemType: type,
      ...(folderId !== undefined ? { folderId } : {}),
      ...(includeRetired ? {} : { status: { not: ItemStatus.RETIRED } }),
      ...(productId !== undefined ? { productId } : {}),
    },
    orderBy: { createdAt: "desc" },
    include: { createdBy: true },
  });
  if (items.length === 0) return [];

  const versions = (await delegateFor(type).findMany({
    where: { traceItemId: { in: items.map((i) => i.id) } },
  })) as VersionRow[];

  const itemById = new Map(items.map((i) => [i.id, i]));
  const versionByItemId = new Map<string, VersionRow>();
  for (const v of versions) {
    if (v.versionNumber === itemById.get(v.traceItemId)?.currentVersionNo) {
      versionByItemId.set(v.traceItemId, v);
    }
  }

  return items.map((item) => ({
    item,
    version: versionByItemId.get(item.id) ?? null,
  }));
}

/** Count of RETIRED items hidden by the default view, for a "show retired" toggle. */
export async function countRetiredItems(
  type: ItemType,
  folderId?: string | null,
  productId?: string | null
) {
  return db.traceItem.count({
    where: {
      itemType: type,
      status: ItemStatus.RETIRED,
      ...(folderId !== undefined ? { folderId } : {}),
      ...(productId !== undefined ? { productId } : {}),
    },
  });
}

/**
 * Distinct previously-entered values for one field on one item type's
 * version table (e.g. every Category ever typed on a Design Input), for a
 * "select an existing value or type a new one" suggestion list.
 */
export async function getDistinctFieldValues(type: ItemType, fieldKey: string): Promise<string[]> {
  const rows = (await delegateFor(type).findMany({
    where: { [fieldKey]: { not: null } },
    select: { [fieldKey]: true },
    distinct: [fieldKey],
    orderBy: { [fieldKey]: "asc" },
  })) as Record<string, string | null>[];
  return rows
    .map((r) => r[fieldKey])
    .filter((v): v is string => typeof v === "string" && v.trim() !== "");
}

/** Lightweight item list for populating link-target pickers. Retired items
 * are excluded — linking to something no longer active isn't useful and
 * would just add clutter to the dropdown.
 *
 * `productId`, when given, restricts product-scoped candidates to that one
 * product while still including every unscoped (Quality Operations) item —
 * e.g. a CAPA can still address a Risk Analysis, but only the current
 * product's Risk Analyses show up as candidates. Omit it to show everything
 * regardless of product. */
export async function listItemSummaries(types: ItemType[], excludeId?: string, productId?: string) {
  return db.traceItem.findMany({
    where: {
      itemType: { in: types },
      status: { not: ItemStatus.RETIRED },
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...(productId ? { OR: [{ productId }, { productId: null }] } : {}),
    },
    select: {
      id: true,
      humanCode: true,
      title: true,
      itemType: true,
      status: true,
      currentVersionNo: true,
    },
    orderBy: { humanCode: "asc" },
  });
}

/**
 * Batched current-version content lookup for a set of items of possibly
 * different types (e.g. the "other side" of each trace link on an item's
 * detail page) — one query per item type involved, not one per item.
 */
export async function getCurrentVersionsForItems(
  items: { id: string; itemType: ItemType; currentVersionNo: number }[]
): Promise<Map<string, Record<string, unknown>>> {
  const byType = new Map<ItemType, typeof items>();
  for (const item of items) {
    const bucket = byType.get(item.itemType);
    if (bucket) bucket.push(item);
    else byType.set(item.itemType, [item]);
  }

  const result = new Map<string, Record<string, unknown>>();
  await Promise.all(
    Array.from(byType.entries()).map(async ([type, typeItems]) => {
      const versions = (await delegateFor(type).findMany({
        where: { traceItemId: { in: typeItems.map((i) => i.id) } },
      })) as VersionRow[];
      const versionNoById = new Map(typeItems.map((i) => [i.id, i.currentVersionNo]));
      for (const v of versions) {
        if (v.versionNumber === versionNoById.get(v.traceItemId)) {
          result.set(v.traceItemId, toPlainVersionData(v));
        }
      }
    })
  );
  return result;
}

export async function getItemWithCurrentVersion(type: ItemType, traceItemId: string) {
  const item = await db.traceItem.findUnique({
    where: { id: traceItemId },
    include: { createdBy: true },
  });
  if (!item || item.itemType !== type) return null;

  const versions = (await delegateFor(type).findMany({
    where: { traceItemId },
  })) as VersionRow[];
  const version = versions.find((v) => v.versionNumber === item.currentVersionNo) ?? null;

  return { item, version };
}

/**
 * Plain status change, not yet e-signature-gated (that arrives in Phase 5 for
 * APPROVED/EFFECTIVE transitions specifically). Fine for DRAFT/IN_REVIEW/
 * REJECTED/RETIRED/OBSOLETE bookkeeping in the meantime.
 */
export async function updateItemStatus(traceItemId: string, status: ItemStatus, actor: Actor) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM trace_items WHERE id = ${traceItemId} FOR UPDATE`;
    const before = await tx.traceItem.findUniqueOrThrow({ where: { id: traceItemId } });
    if (!manualStatusChoices(before.status).includes(status)) return before;

    // Design Input only: retiring frees its "<categoryNumber>.<itemNumber>"
    // slot for reuse by a later item — the TraceItem itself is kept (never
    // deleted), just its humanCode gets a "(retired)" suffix so the freed
    // short code can't collide with this now-inactive record. Guarded by
    // the pattern match so this only fires once, the first time an item in
    // the category-code scheme is retired.
    let humanCode = before.humanCode;
    if (
      status === ItemStatus.RETIRED &&
      before.itemType === ItemType.DESIGN_INPUT &&
      DESIGN_INPUT_CODE_PATTERN.test(before.humanCode)
    ) {
      humanCode = `${before.humanCode} (retired)`;
      await tx.designInputCodeSlot.deleteMany({ where: { traceItemId } });
    }

    const updated = await tx.traceItem.update({
      where: { id: traceItemId },
      data: { status, humanCode },
    });

    await writeAuditLog(tx, {
      entityType: before.itemType,
      entityId: traceItemId,
      action: AuditAction.STATUS_CHANGE,
      actor,
      beforeState: { status: before.status, humanCode: before.humanCode },
      afterState: { status, humanCode },
    });

    return updated;
  });
}

export async function listVersionHistory(type: ItemType, traceItemId: string) {
  const versions = (await delegateFor(type).findMany({
    where: { traceItemId },
    orderBy: { versionNumber: "desc" },
    include: { createdBy: true },
  })) as VersionRow[];
  return versions;
}
