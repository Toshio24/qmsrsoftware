"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { canEdit } from "@/lib/domain/roles";
import { db } from "@/lib/server/db";
import { updateItemStatus } from "@/lib/server/repository/items";
import { manualStatusChoices, statusLabel } from "@/lib/domain/statusRules";
import type { ItemStatus } from "@/generated/prisma/enums";

export async function moveCardAction(slug: string, traceItemId: string, status: ItemStatus): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!canEdit(user.role)) return { error: "Your role is read only." };
  const item = await db.traceItem.findUnique({ where: { id: traceItemId } });
  if (!item) return { error: "Record not found." };
  if (!manualStatusChoices(item.status).includes(status)) {
    return {
      error: ["APPROVED", "EFFECTIVE", "REJECTED"].includes(status)
        ? `${statusLabel(status)} needs a signature. Open ${item.humanCode} and sign it there.`
        : `${item.humanCode} can't go from ${statusLabel(item.status)} to ${statusLabel(status)}.`,
    };
  }
  await updateItemStatus(traceItemId, status, user);
  revalidatePath(`/items/${slug}`);
  return {};
}
