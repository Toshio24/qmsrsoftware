"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { canEdit } from "@/lib/domain/roles";
import { addTraceLink, removeTraceLink } from "@/lib/server/repository/links";
import { addDocumentLink, removeDocumentLink } from "@/lib/server/documents/links";
import { LinkType } from "@/generated/prisma/enums";

export async function connectAction(from: string, to: string, linkType: LinkType | "DOCUMENT"): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!canEdit(user.role)) return { error: "Your role is read only." };
  if (linkType !== "DOCUMENT" && !Object.values(LinkType).includes(linkType)) return { error: "Unknown relationship." };
  const result =
    linkType === "DOCUMENT" ? await addDocumentLink(from, to, user) : await addTraceLink(from, to, linkType, user);
  if (!result.success) return { error: result.error };
  revalidatePath("/", "layout");
  return {};
}

export async function disconnectAction(linkId: string, kind: "trace" | "doc"): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!canEdit(user.role)) return { error: "Your role is read only." };
  if (kind === "doc") await removeDocumentLink(linkId, user);
  else await removeTraceLink(linkId, user);
  revalidatePath("/", "layout");
  return {};
}
