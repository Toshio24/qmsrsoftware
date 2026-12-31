import "server-only";
import { db } from "@/lib/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { ItemStatus } from "@/generated/prisma/enums";

/** Why nothing more can be added to this record, if it can't. */
export async function unusableReason(traceItemId: string): Promise<string | null> {
  const item = await db.traceItem.findUnique({ where: { id: traceItemId }, select: { status: true } });
  if (!item) return "Record not found.";
  return item.status === ItemStatus.RETIRED ? "This record is retired and can't be changed." : null;
}

export async function isRetired(tx: Prisma.TransactionClient, traceItemId: string): Promise<boolean> {
  const item = await tx.traceItem.findUnique({ where: { id: traceItemId }, select: { status: true } });
  return item?.status === ItemStatus.RETIRED;
}
