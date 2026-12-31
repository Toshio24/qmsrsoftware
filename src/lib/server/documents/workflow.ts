// Draft -> In review (reviewers sign) -> Pending approval (final approver signs)
// -> Approved. Every step runs under the document's row lock.

import "server-only";
import crypto from "node:crypto";
import { db } from "@/lib/server/db";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { verifySigner, type Result } from "@/lib/server/signing";
import { lockDocument, loadYDoc, type Client } from "@/lib/collab/store";
import { emptySections, hasOutsideImages, hasSuggestions, stripGuidance, textOf, ydocToJSON } from "@/lib/editor/content";
import {
  AuditAction,
  DocumentStatus,
  ReviewVerdict,
  RoundOutcome,
  SignatureMeaning,
  UserRole,
} from "@/generated/prisma/enums";
import { catalogByKey, revisionLabel } from "@/lib/ddf/catalog";
import { canApprove, canEdit, canManageQuality } from "@/lib/domain/roles";
import { ATTESTATION_TEXT } from "@/lib/domain/attestation";

type User = Actor & { role: UserRole };

const fail = (error: string): Result => ({ success: false, error });
const OK: Result = { success: true };

/** JSON with sorted keys, so the hash survives a round trip through Postgres jsonb. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(record[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export const hashContent = (title: string, content: unknown) =>
  crypto.createHash("sha256").update(canonical({ title, content })).digest("hex");

/**
 * Everyone who has written in the current revision. They may not give final
 * approval. Creating the document from a template doesn't count as writing.
 */
export async function revisionEditors(documentId: string, client: Client = db): Promise<Set<string>> {
  const [first, lastApproved] = await Promise.all([
    client.documentUpdate.findFirst({ where: { documentId }, orderBy: { id: "asc" }, select: { id: true } }),
    client.reviewRound.findFirst({
      where: { documentId, outcome: RoundOutcome.APPROVED },
      orderBy: { submittedAt: "desc" },
      select: { submittedAt: true },
    }),
  ]);
  const rows = await client.documentUpdate.findMany({
    where: {
      documentId,
      ...(first ? { id: { gt: first.id } } : {}),
      ...(lastApproved ? { createdAt: { gt: lastApproved.submittedAt } } : {}),
    },
    distinct: ["userId"],
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId));
}

/** For a report: the message explaining why it can't be submitted yet, if any. */
export async function protocolBlocker(doc: { catalogKey: string; productId: string | null }) {
  const protocolKey = catalogByKey.get(doc.catalogKey)?.protocolKey;
  if (!protocolKey) return null;
  const approved = await db.reviewRound.findFirst({
    where: {
      outcome: RoundOutcome.APPROVED,
      document: {
        catalogKey: protocolKey,
        productId: doc.productId,
        status: { not: DocumentStatus.OBSOLETE },
      },
    },
  });
  if (approved) return null;
  const title = catalogByKey.get(protocolKey)!.title;
  return `The ${title} must be approved before this report can be submitted.`;
}

export async function submitForReview(input: {
  documentId: string;
  reviewers: { userId: string; function: string }[];
  approverId: string;
  changeSummary: string;
  password: string;
  actor: User;
}): Promise<Result> {
  const { actor, documentId, reviewers, approverId } = input;
  if (!canEdit(actor.role)) return fail("Your role is read only.");
  const changeSummary = input.changeSummary.trim();
  if (!changeSummary) return fail("Describe what changed in this revision.");
  if (reviewers.length === 0) return fail("Add at least one reviewer.");

  const reviewerIds = reviewers.map((r) => r.userId);
  if (new Set(reviewerIds).size !== reviewerIds.length) return fail("Each reviewer can only be added once.");
  if (reviewerIds.includes(actor.id)) return fail("You can't review your own submission.");
  if (approverId === actor.id) return fail("You can't give final approval to your own submission.");
  if (reviewerIds.includes(approverId)) return fail("The final approver must be different from the reviewers.");

  const people = await db.user.findMany({
    where: { id: { in: [...reviewerIds, approverId] }, isActive: true },
  });
  const byId = new Map(people.map((p) => [p.id, p]));
  if (reviewerIds.some((id) => !byId.get(id) || !canEdit(byId.get(id)!.role))) {
    return fail("A selected reviewer is inactive or read only.");
  }
  const approver = byId.get(approverId);
  if (!approver || !canApprove(approver.role)) return fail("Choose an active user with approval rights.");

  const signed = await verifySigner(actor, input.password);
  if (!signed.success) return signed;

  const doc = await db.document.findUniqueOrThrow({ where: { id: documentId } });
  const blocker = await protocolBlocker(doc);
  if (blocker) return fail(blocker);

  return db.$transaction(async (tx) => {
    await lockDocument(tx, documentId);
    const current = await tx.document.findUniqueOrThrow({ where: { id: documentId } });
    if (current.status !== DocumentStatus.DRAFT) return fail("This document is no longer a draft.");
    if ((await revisionEditors(documentId, tx)).has(approverId)) {
      return fail(`${approver.fullName} has written in this revision, so can't be its final approver.`);
    }

    const content = stripGuidance(ydocToJSON(await loadYDoc(documentId, tx)));
    if (!textOf(content).trim()) return fail("The document is empty.");
    if (hasSuggestions(content)) return fail("Accept or reject every suggestion before submitting.");
    if (hasOutsideImages(content)) return fail("Remove pictures that weren't uploaded here before submitting.");
    const contentHash = hashContent(current.title, content);

    const round = await tx.reviewRound.create({
      data: {
        documentId,
        revisionNumber: current.revisionNumber,
        title: current.title,
        content: content as object,
        contentHash,
        changeSummary,
        submittedById: actor.id,
        approverId,
        assignments: {
          create: reviewers.map((r) => ({ reviewerId: r.userId, function: r.function })),
        },
      },
    });
    await tx.eSignature.create({
      data: {
        entityType: "ReviewRound",
        entityId: round.id,
        signerId: actor.id,
        meaning: SignatureMeaning.AUTHORED,
        attestationTextSnapshot: ATTESTATION_TEXT,
        contentHash,
      },
    });
    await tx.document.update({ where: { id: documentId }, data: { status: DocumentStatus.IN_REVIEW } });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: documentId,
      action: AuditAction.SUBMIT,
      actor,
      beforeState: { status: current.status },
      afterState: {
        status: DocumentStatus.IN_REVIEW,
        revision: revisionLabel(current.revisionNumber),
        contentHash,
        reviewers,
        approverId,
      },
      reasonForChange: changeSummary,
    });
    return OK;
  });
}

export async function decideReview(input: {
  roundId: string;
  verdict: ReviewVerdict;
  comment: string;
  password: string;
  actor: User;
}): Promise<Result> {
  const { actor, roundId, verdict } = input;
  const comment = input.comment.trim();
  if (!canEdit(actor.role)) return fail("Your role is read only.");
  if (verdict === ReviewVerdict.CHANGES_REQUESTED && !comment) return fail("Say what needs to change.");
  const signed = await verifySigner(actor, input.password);
  if (!signed.success) return signed;

  const { documentId } = await db.reviewRound.findUniqueOrThrow({ where: { id: roundId } });
  return db.$transaction(async (tx) => {
    await lockDocument(tx, documentId);
    const round = await tx.reviewRound.findUniqueOrThrow({
      where: { id: roundId },
      include: { assignments: true, document: true },
    });
    const mine = round.assignments.find((a) => a.reviewerId === actor.id);
    if (round.outcome !== RoundOutcome.PENDING || round.document.status !== DocumentStatus.IN_REVIEW) {
      return fail("This review is no longer open.");
    }
    if (!mine || mine.verdict) return fail("You have no pending review on this document.");

    await tx.reviewAssignment.update({
      where: { id: mine.id },
      data: { verdict, comment: comment || null, decidedAt: new Date() },
    });
    await tx.eSignature.create({
      data: {
        entityType: "ReviewRound",
        entityId: roundId,
        signerId: actor.id,
        meaning:
          verdict === ReviewVerdict.APPROVED ? SignatureMeaning.REVIEWED : SignatureMeaning.REJECTED,
        attestationTextSnapshot: ATTESTATION_TEXT,
        contentHash: round.contentHash,
      },
    });

    let status: DocumentStatus = DocumentStatus.IN_REVIEW;
    if (verdict === ReviewVerdict.CHANGES_REQUESTED) {
      status = DocumentStatus.DRAFT;
      await tx.reviewRound.update({
        where: { id: roundId },
        data: { outcome: RoundOutcome.CHANGES_REQUESTED, closingComment: comment, closedAt: new Date() },
      });
    } else if (round.assignments.every((a) => a.id === mine.id || a.verdict === ReviewVerdict.APPROVED)) {
      status = DocumentStatus.PENDING_APPROVAL;
    }
    await tx.document.update({ where: { id: documentId }, data: { status } });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: documentId,
      action: AuditAction.REVIEW_DECISION,
      actor,
      afterState: { verdict, function: mine.function, status, contentHash: round.contentHash },
      reasonForChange: comment || undefined,
    });
    return OK;
  });
}

export async function decideApproval(input: {
  roundId: string;
  approve: boolean;
  comment: string;
  password: string;
  actor: User;
}): Promise<Result> {
  const { actor, roundId, approve } = input;
  const comment = input.comment.trim();
  if (!approve && !comment) return fail("Say why it is being rejected.");
  if (!canApprove(actor.role)) return fail("Your role can't approve documents.");
  const signed = await verifySigner(actor, input.password);
  if (!signed.success) return signed;

  const { documentId } = await db.reviewRound.findUniqueOrThrow({ where: { id: roundId } });
  return db.$transaction(async (tx) => {
    await lockDocument(tx, documentId);
    const round = await tx.reviewRound.findUniqueOrThrow({
      where: { id: roundId },
      include: { document: true },
    });
    if (round.outcome !== RoundOutcome.PENDING || round.document.status !== DocumentStatus.PENDING_APPROVAL) {
      return fail("This document isn't waiting for final approval.");
    }
    if (round.approverId !== actor.id) return fail("You are not the final approver for this submission.");
    if (hashContent(round.title, round.content) !== round.contentHash) {
      return fail("Integrity check failed: the submitted content doesn't match its signature hash.");
    }

    const status = approve ? DocumentStatus.APPROVED : DocumentStatus.DRAFT;
    await tx.reviewRound.update({
      where: { id: roundId },
      data: {
        outcome: approve ? RoundOutcome.APPROVED : RoundOutcome.REJECTED,
        closingComment: comment || null,
        closedAt: new Date(),
      },
    });
    await tx.eSignature.create({
      data: {
        entityType: "ReviewRound",
        entityId: roundId,
        signerId: actor.id,
        meaning: approve ? SignatureMeaning.APPROVED : SignatureMeaning.REJECTED,
        attestationTextSnapshot: ATTESTATION_TEXT,
        contentHash: round.contentHash,
      },
    });
    await tx.document.update({ where: { id: documentId }, data: { status, updatedAt: new Date() } });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: documentId,
      action: AuditAction.APPROVAL,
      actor,
      afterState: {
        status,
        approved: approve,
        revision: revisionLabel(round.revisionNumber),
        contentHash: round.contentHash,
      },
      reasonForChange: comment || undefined,
    });
    return OK;
  });
}

export async function withdrawSubmission(documentId: string, reason: string, actor: User): Promise<Result> {
  if (!canEdit(actor.role)) return fail("Your role is read only.");
  if (!reason.trim()) return fail("Give a reason for withdrawing.");
  return db.$transaction(async (tx) => {
    await lockDocument(tx, documentId);
    const round = await tx.reviewRound.findFirst({
      where: { documentId, outcome: RoundOutcome.PENDING },
    });
    if (!round) return fail("Nothing to withdraw.");
    if (round.submittedById !== actor.id && !canManageQuality(actor.role)) {
      return fail("Only the submitter or Quality can withdraw.");
    }
    await tx.reviewRound.update({
      where: { id: round.id },
      data: { outcome: RoundOutcome.WITHDRAWN, closingComment: reason.trim(), closedAt: new Date() },
    });
    await tx.document.update({ where: { id: documentId }, data: { status: DocumentStatus.DRAFT } });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: documentId,
      action: AuditAction.WITHDRAW,
      actor,
      reasonForChange: reason.trim(),
    });
    return OK;
  });
}

export async function startRevision(documentId: string, reason: string, actor: User): Promise<Result> {
  if (!canEdit(actor.role)) return fail("Your role is read only.");
  if (!reason.trim()) return fail("Give the reason for the new revision.");
  return db.$transaction(async (tx) => {
    await lockDocument(tx, documentId);
    const doc = await tx.document.findUniqueOrThrow({ where: { id: documentId } });
    if (doc.status !== DocumentStatus.APPROVED) return fail("Only an approved document can be revised.");
    await tx.document.update({
      where: { id: documentId },
      data: { status: DocumentStatus.DRAFT, revisionNumber: doc.revisionNumber + 1 },
    });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: documentId,
      action: AuditAction.REVISE,
      actor,
      afterState: { revision: revisionLabel(doc.revisionNumber + 1) },
      reasonForChange: reason.trim(),
    });
    return OK;
  });
}

export async function retireDocument(
  documentId: string,
  reason: string,
  password: string,
  actor: User
): Promise<Result> {
  if (!canManageQuality(actor.role)) return fail("Only Quality can make a document obsolete.");
  if (!reason.trim()) return fail("Give a reason.");
  const signed = await verifySigner(actor, password);
  if (!signed.success) return signed;
  return db.$transaction(async (tx) => {
    await lockDocument(tx, documentId);
    const doc = await tx.document.findUniqueOrThrow({ where: { id: documentId } });
    if (doc.status === DocumentStatus.IN_REVIEW || doc.status === DocumentStatus.PENDING_APPROVAL) {
      return fail("Withdraw the open review first.");
    }
    if (doc.status === DocumentStatus.OBSOLETE) return fail("This document is already obsolete.");
    await tx.document.update({ where: { id: documentId }, data: { status: DocumentStatus.OBSOLETE } });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: documentId,
      action: AuditAction.STATUS_CHANGE,
      actor,
      beforeState: { status: doc.status },
      afterState: { status: DocumentStatus.OBSOLETE },
      reasonForChange: reason.trim(),
    });
    return OK;
  });
}

/** What to warn the author about before submitting. */
export async function getDraftProblems(documentId: string) {
  const content = ydocToJSON(await loadYDoc(documentId));
  return { emptySections: emptySections(content), suggestions: hasSuggestions(content) };
}
