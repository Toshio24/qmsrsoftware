"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { canEdit } from "@/lib/domain/roles";
import { applySync, planSync, type SyncPlan } from "@/lib/server/traceSync";

export type SyncResult = { plan: SyncPlan; applied: boolean } | { error: string };

export async function syncAction(documentId: string, apply: boolean): Promise<SyncResult> {
  const user = await requireUser();
  if (!canEdit(user.role)) return { error: "Your role is read only." };
  const plan = apply ? await applySync(documentId, user) : await planSync(documentId);
  if (typeof plan === "string") return { error: plan };
  if (apply) revalidatePath("/", "layout");
  return { plan, applied: apply };
}
