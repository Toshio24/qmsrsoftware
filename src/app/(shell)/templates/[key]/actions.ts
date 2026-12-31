"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";
import { UserRole, AuditAction } from "@/generated/prisma/enums";
import { db } from "@/lib/server/db";
import { writeAuditLog } from "@/lib/server/audit";
import { catalogByKey } from "@/lib/ddf/catalog";
import { templateContent } from "@/lib/ddf/templates";
import { assertValidContent } from "@/lib/editor/content";

export async function saveTemplateAction(catalogKey: string, json: string | null): Promise<{ error?: string }> {
  const actor = await requireRole([UserRole.ADMIN, UserRole.QA]);
  if (!catalogByKey.has(catalogKey)) return { error: "Unknown template." };

  let content;
  try {
    // null restores the standard text as a new version.
    content = assertValidContent(json === null ? templateContent(catalogKey) : JSON.parse(json));
  } catch {
    return { error: "That content could not be saved." };
  }
  await db.$transaction(async (tx) => {
    const version = await tx.templateVersion.create({
      data: { catalogKey, content: content as object, createdById: actor.id },
    });
    await writeAuditLog(tx, {
      entityType: "Template",
      entityId: catalogKey,
      action: AuditAction.UPDATE,
      actor,
      afterState: { versionId: version.id, restoredStandard: json === null },
    });
  });
  revalidatePath("/templates", "layout");
  return {};
}
