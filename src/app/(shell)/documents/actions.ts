"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/auth/session";
import { lockDocument } from "@/lib/collab/store";
import { writeAuditLog } from "@/lib/server/audit";
import { AuditAction, ItemStatus, ItemType, ReviewVerdict } from "@/generated/prisma/enums";
import { unusableReason } from "@/lib/server/repository/usable";
import { canEdit, canManageQuality, REVIEW_FUNCTIONS } from "@/lib/domain/roles";
import { catalogByKey, CUSTOM_KEY } from "@/lib/ddf/catalog";
import { getItemTypeConfig } from "@/lib/domain/itemTypes";
import { createDocument } from "@/lib/server/documents/repository";
import { addDocumentLink, removeDocumentLink } from "@/lib/server/documents/links";
import {
  decideApproval,
  decideReview,
  retireDocument,
  startRevision,
  submitForReview,
  withdrawSubmission,
} from "@/lib/server/documents/workflow";

export type FormState = { error?: string };

const text = (form: FormData, key: string) => String(form.get(key) ?? "");

/** Everything showing document status, including the sidebar's action count. */
const refresh = () => revalidatePath("/", "layout");

export async function createDocumentAction(_prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const catalogKey = text(form, "catalogKey");
  if (!catalogByKey.has(catalogKey) && catalogKey !== CUSTOM_KEY) return { error: "Unknown document type." };
  const title = text(form, "title").slice(0, 200);
  if (catalogKey === CUSTOM_KEY && !title.trim()) return { error: "Give the document a title." };

  const productId = text(form, "productId") || null;
  const traceItemId = text(form, "traceItemId") || null;
  if (productId && !(await db.product.findUnique({ where: { id: productId } }))) return { error: "Product not found." };
  const unusable = traceItemId ? await unusableReason(traceItemId) : null;
  if (unusable) return { error: unusable };
  if (catalogByKey.get(catalogKey)?.scope === "product" && !productId) return { error: "Choose a product first." };

  const doc = await createDocument({
    catalogKey,
    productId,
    traceItemId,
    title,
    actor,
  });
  refresh();
  redirect(`/documents/${doc.id}`);
}

export async function renameDocumentAction(documentId: string, title: string): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const next = title.trim().slice(0, 200);
  if (!next) return { error: "A title is required." };

  const result = await db.$transaction(async (tx) => {
    // The same lock submission takes, so a title can't change under a signature.
    await lockDocument(tx, documentId);
    const doc = await tx.document.findUniqueOrThrow({ where: { id: documentId } });
    if (doc.status !== "DRAFT") return { error: "Only drafts can be renamed." };
    if (doc.title !== next) {
      await tx.document.update({ where: { id: documentId }, data: { title: next, updatedAt: new Date() } });
      await writeAuditLog(tx, {
        entityType: "Document",
        entityId: documentId,
        action: AuditAction.UPDATE,
        actor,
        beforeState: { title: doc.title },
        afterState: { title: next },
      });
    }
    return {};
  });
  refresh();
  return result;
}

export async function submitAction(documentId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  const users = form.getAll("reviewerId").map(String);
  const functions = form.getAll("reviewerFunction").map(String);
  const reviewers = users
    .map((userId, i) => ({ userId, function: functions[i] ?? "" }))
    .filter((r) => r.userId);
  if (reviewers.some((r) => !(REVIEW_FUNCTIONS as readonly string[]).includes(r.function))) {
    return { error: "Choose a function for each reviewer." };
  }
  const result = await submitForReview({
    documentId,
    reviewers,
    approverId: text(form, "approverId"),
    changeSummary: text(form, "changeSummary"),
    password: text(form, "password"),
    actor,
  });
  if (!result.success) return { error: result.error };
  refresh();
  return {};
}

export async function reviewAction(roundId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  const verdict = text(form, "verdict");
  if (verdict !== ReviewVerdict.APPROVED && verdict !== ReviewVerdict.CHANGES_REQUESTED) {
    return { error: "Choose a decision." };
  }
  const result = await decideReview({
    roundId,
    verdict,
    comment: text(form, "comment"),
    password: text(form, "password"),
    actor,
  });
  if (!result.success) return { error: result.error };
  refresh();
  return {};
}

export async function approvalAction(roundId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  const decision = text(form, "verdict");
  if (decision !== "approve" && decision !== "reject") return { error: "Choose a decision." };
  const result = await decideApproval({
    roundId,
    approve: decision === "approve",
    comment: text(form, "comment"),
    password: text(form, "password"),
    actor,
  });
  if (!result.success) return { error: result.error };
  refresh();
  return {};
}

export async function withdrawAction(documentId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  const result = await withdrawSubmission(documentId, text(form, "reason"), actor);
  if (!result.success) return { error: result.error };
  refresh();
  return {};
}

export async function reviseAction(documentId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  const result = await startRevision(documentId, text(form, "reason"), actor);
  if (!result.success) return { error: result.error };
  refresh();
  return {};
}

export async function retireAction(documentId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  const result = await retireDocument(documentId, text(form, "reason"), text(form, "password"), actor);
  if (!result.success) return { error: result.error };
  refresh();
  return {};
}

// ---------- Comments ----------

export async function addCommentAction(input: {
  documentId: string;
  body: string;
  quote?: string;
  /** Where the quote starts, to tell repeated words apart. */
  offset?: number;
  parentId?: string;
}): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const body = input.body.trim().slice(0, 4000);
  if (!body) return { error: "Write a comment first." };

  if (input.parentId) {
    const parent = await db.comment.findUnique({ where: { id: input.parentId } });
    // Replies hang off the first comment; a reply to a reply would never be shown.
    if (!parent || parent.documentId !== input.documentId || parent.parentId) return { error: "Comment not found." };
  }
  await db.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: {
        documentId: input.documentId,
        parentId: input.parentId ?? null,
        authorId: actor.id,
        body,
        quote: input.quote?.slice(0, 500) || null,
        anchorFrom: input.quote && Number.isInteger(input.offset) ? input.offset : undefined,
      },
    });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: input.documentId,
      action: AuditAction.COMMENT,
      actor,
      afterState: { commentId: comment.id, body },
    });
  });
  revalidatePath(`/documents/${input.documentId}`);
  return {};
}

export async function resolveCommentAction(commentId: string, resolved: boolean): Promise<void> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return;
  const comment = await db.comment.findUniqueOrThrow({ where: { id: commentId } });
  await db.$transaction(async (tx) => {
    await tx.comment.update({
      where: { id: commentId },
      data: { resolvedAt: resolved ? new Date() : null, resolvedById: resolved ? actor.id : null },
    });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: comment.documentId,
      action: AuditAction.COMMENT,
      actor,
      afterState: { commentId, resolved },
    });
  });
  revalidatePath(`/documents/${comment.documentId}`);
}

// ---------- History ----------

export async function checkpointAction(documentId: string, updateId: string, name: string): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  if (!name.trim()) return { error: "Give the version a name." };
  if (!/^\d{1,18}$/.test(updateId)) return { error: "Version not found." };
  const update = await db.documentUpdate.findFirst({ where: { id: BigInt(updateId), documentId } });
  if (!update) return { error: "Version not found." };
  await db.documentCheckpoint.create({
    data: { documentId, updateId: update.id, name: name.trim().slice(0, 120), createdById: actor.id },
  });
  revalidatePath(`/documents/${documentId}/history`);
  return {};
}

export async function recordRestoreAction(documentId: string, updateId: string): Promise<void> {
  const actor = await requireUser();
  if (!canEdit(actor.role) || !/^\d{1,18}$/.test(updateId)) return;
  const restorable = await db.documentUpdate.findFirst({
    where: { id: BigInt(updateId), documentId, document: { status: "DRAFT" } },
  });
  if (!restorable) return;
  await writeAuditLog(db, {
    entityType: "Document",
    entityId: documentId,
    action: AuditAction.RESTORE,
    actor,
    afterState: { restoredToUpdate: updateId },
  });
}

// ---------- Inserting records ----------

export async function recordsForInsertAction(documentId: string, type: ItemType) {
  await requireUser();
  if (!Object.values(ItemType).includes(type)) return [];
  const doc = await db.document.findUniqueOrThrow({ where: { id: documentId } });
  const items = await db.traceItem.findMany({
    where: {
      itemType: type,
      status: { not: ItemStatus.RETIRED },
      ...(doc.productId ? { OR: [{ productId: doc.productId }, { productId: null }] } : {}),
    },
  });
  return items
    .sort((a, b) => a.humanCode.localeCompare(b.humanCode, undefined, { numeric: true }))
    .map((i) => ({
      code: i.humanCode,
      title: i.title,
      status: i.status.replaceAll("_", " ").toLowerCase(),
      label: getItemTypeConfig(i.itemType).label,
    }));
}

// ---------- Applicability ----------

export async function setApplicabilityAction(_prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  if (!canManageQuality(actor.role)) return { error: "Only Quality or an administrator can change applicability." };
  const productId = text(form, "productId");
  const catalogKey = text(form, "catalogKey");
  const applicable = text(form, "applicable") === "true";
  const justification = text(form, "justification").trim();
  if (!catalogByKey.has(catalogKey)) return { error: "Unknown document type." };
  if (!justification) return { error: "A justification is required." };
  if (justification.length > 1000) return { error: "Keep the justification under 1000 characters." };
  if (!(await db.product.findUnique({ where: { id: productId } }))) return { error: "Product not found." };

  await db.$transaction(async (tx) => {
    const data = { applicable, justification, setById: actor.id, setAt: new Date() };
    await tx.applicability.upsert({
      where: { productId_catalogKey: { productId, catalogKey } },
      create: { productId, catalogKey, ...data },
      update: data,
    });
    await writeAuditLog(tx, {
      entityType: "Product",
      entityId: productId,
      action: AuditAction.UPDATE,
      actor,
      afterState: { catalogKey, applicable },
      reasonForChange: justification,
    });
  });
  refresh();
  return {};
}

// ---------- Traceability between documents ----------

export async function addDocumentLinkAction(sourceId: string, targetId: string): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const result = await addDocumentLink(sourceId, targetId, actor);
  refresh();
  return result.success ? {} : { error: result.error };
}

export async function removeDocumentLinkAction(linkId: string): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const result = await removeDocumentLink(linkId, actor);
  refresh();
  return result.success ? {} : { error: result.error };
}
