import "server-only";
import crypto from "node:crypto";
import { db } from "@/lib/server/db";
import { verifySigner } from "@/lib/server/signing";
import { AuditAction, ItemStatus, ItemType, SignatureMeaning } from "@/generated/prisma/enums";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { getItemWithCurrentVersion, listVersionHistory, toPlainVersionData } from "./items";
import { ATTESTATION_TEXT } from "@/lib/domain/attestation";

/** Which current statuses a signed transition into `targetStatus` may start from. */
const VALID_SIGNED_TRANSITIONS: Partial<Record<ItemStatus, ItemStatus[]>> = {
  [ItemStatus.APPROVED]: [ItemStatus.DRAFT, ItemStatus.IN_REVIEW],
  [ItemStatus.REJECTED]: [ItemStatus.DRAFT, ItemStatus.IN_REVIEW],
  [ItemStatus.EFFECTIVE]: [ItemStatus.APPROVED],
};

export type SignResult = { success: true } | { success: false; error: string };

function computeContentHash(data: Record<string, unknown>): string {
  const sorted = Object.keys(data)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = data[key];
      return acc;
    }, {});
  return crypto.createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

/**
 * Signs the item's current version and moves it to `targetStatus`. Requires
 * re-entering the signer's password (checked here, independent of the
 * session) — see plan §"Electronic signatures" (21 CFR 11.200(a)(1)).
 */
export async function signAndTransition({
  itemType,
  traceItemId,
  targetStatus,
  meaning,
  password,
  actor,
}: {
  itemType: ItemType;
  traceItemId: string;
  targetStatus: ItemStatus;
  meaning: SignatureMeaning;
  password: string;
  actor: Actor;
}): Promise<SignResult> {
  // What a signature means follows from what it does; the request can't say otherwise.
  const expected = targetStatus === ItemStatus.REJECTED ? SignatureMeaning.REJECTED : SignatureMeaning.APPROVED;
  if (meaning !== expected) return { success: false, error: "That signature doesn't match the action." };

  const passwordCheck = await verifySigner(actor, password);
  if (!passwordCheck.success) return passwordCheck;

  const result = await getItemWithCurrentVersion(itemType, traceItemId);
  if (!result || !result.version) return { success: false, error: "Item not found." };
  const { item, version } = result;

  const allowedFrom = VALID_SIGNED_TRANSITIONS[targetStatus];
  if (!allowedFrom || !allowedFrom.includes(item.status)) {
    return {
      success: false,
      error: `Can't sign into ${targetStatus} from ${item.status}.`,
    };
  }

  // Segregation of duties: whoever wrote the version can't approve it.
  if (version.createdById === actor.id) {
    return { success: false, error: "You wrote this version, so someone else has to sign it off." };
  }

  const contentHash = computeContentHash(toPlainVersionData(version));

  const done = await db.$transaction(async (tx) => {
    // Only if nothing changed since the signer looked: a signature must never
    // carry over to text it wasn't given for.
    const moved = await tx.traceItem.updateMany({
      where: { id: traceItemId, status: item.status, currentVersionNo: version.versionNumber },
      data: { status: targetStatus },
    });
    if (moved.count === 0) return false;

    await tx.eSignature.create({
      data: {
        entityType: itemType,
        entityId: version.id,
        signerId: actor.id,
        meaning,
        attestationTextSnapshot: ATTESTATION_TEXT,
        contentHash,
      },
    });

    await writeAuditLog(tx, {
      entityType: itemType,
      entityId: traceItemId,
      action: AuditAction.SIGNATURE,
      actor,
      beforeState: { status: item.status },
      afterState: { status: targetStatus, meaning, signedVersionId: version.id, contentHash },
      reasonForChange: `Signed version ${version.versionNumber} as ${meaning}`,
    });
    return true;
  });

  return done
    ? { success: true }
    : { success: false, error: "This record changed while you were signing. Reload, review it, then sign." };
}

/** Records a signature (e.g. a peer review sign-off) without changing status. */
export async function signOnly({
  itemType,
  traceItemId,
  meaning,
  password,
  actor,
}: {
  itemType: ItemType;
  traceItemId: string;
  meaning: SignatureMeaning;
  password: string;
  actor: Actor;
}): Promise<SignResult> {
  if (meaning !== SignatureMeaning.REVIEWED) return { success: false, error: "That signature doesn't match the action." };
  const passwordCheck = await verifySigner(actor, password);
  if (!passwordCheck.success) return passwordCheck;

  const result = await getItemWithCurrentVersion(itemType, traceItemId);
  if (!result || !result.version) return { success: false, error: "Item not found." };
  const { item, version } = result;
  if (item.status === ItemStatus.RETIRED || item.status === ItemStatus.OBSOLETE) {
    return { success: false, error: "This record is out of use and can't be signed." };
  }
  if (version.createdById === actor.id) {
    return { success: false, error: "You wrote this version, so someone else has to sign it off." };
  }

  const contentHash = computeContentHash(toPlainVersionData(version));

  const signed = await db.$transaction(async (tx) => {
    // Locks the record, so two tabs can't both pass the duplicate check.
    await tx.$executeRaw`SELECT id FROM trace_items WHERE id = ${traceItemId} FOR UPDATE`;
    if (await tx.eSignature.findFirst({ where: { entityId: version.id, signerId: actor.id, meaning } })) return false;

    await tx.eSignature.create({
      data: {
        entityType: itemType,
        entityId: version.id,
        signerId: actor.id,
        meaning,
        attestationTextSnapshot: ATTESTATION_TEXT,
        contentHash,
      },
    });

    await writeAuditLog(tx, {
      entityType: itemType,
      entityId: traceItemId,
      action: AuditAction.SIGNATURE,
      actor,
      afterState: { meaning, signedVersionId: version.id, contentHash },
      reasonForChange: `Signed version ${version.versionNumber} as ${meaning}`,
    });
    return true;
  });

  return signed ? { success: true } : { success: false, error: "You have already signed this version." };
}

export async function getSignaturesForItem(itemType: ItemType, traceItemId: string) {
  const versions = await listVersionHistory(itemType, traceItemId);
  const versionNumberById = new Map(versions.map((v) => [v.id, v.versionNumber]));
  const versionIds = versions.map((v) => v.id);
  if (versionIds.length === 0) return [];

  const signatures = await db.eSignature.findMany({
    where: { entityId: { in: versionIds } },
    include: { signer: true },
    orderBy: { signedAt: "desc" },
  });

  return signatures.map((sig) => ({
    ...sig,
    versionNumber: versionNumberById.get(sig.entityId) ?? null,
  }));
}
