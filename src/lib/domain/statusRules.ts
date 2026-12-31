import { ItemStatus } from "@/generated/prisma/enums";

/** These transitions require an e-signature (see lib/server/repository/signatures.ts)
 * and can't be set through the plain status control. */
export const SIGNATURE_GATED_STATUSES: ReadonlySet<ItemStatus> = new Set([
  ItemStatus.APPROVED,
  ItemStatus.EFFECTIVE,
  ItemStatus.REJECTED,
]);

const SIGNED: ReadonlySet<ItemStatus> = SIGNATURE_GATED_STATUSES;

/**
 * The statuses a record can be moved to without a signature. A signed record
 * can only be taken out of use, and retiring is permanent.
 */
export function manualStatusChoices(from: ItemStatus): ItemStatus[] {
  if (from === ItemStatus.RETIRED) return [];
  const open: ItemStatus[] = SIGNED.has(from)
    ? [ItemStatus.OBSOLETE, ItemStatus.RETIRED]
    : [ItemStatus.DRAFT, ItemStatus.IN_REVIEW, ItemStatus.OBSOLETE, ItemStatus.RETIRED];
  return open.filter((s) => s !== from);
}

export function statusLabel(status: string): string {
  return status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ");
}
