import "server-only";
import type { JSONContent } from "@tiptap/core";
import { db } from "@/lib/server/db";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { AuditAction, DocumentStatus, RoundOutcome } from "@/generated/prisma/enums";
import { appliesByDefault, catalogByKey, CATALOG, CUSTOM_KEY } from "@/lib/ddf/catalog";
import { templateContent } from "@/lib/ddf/templates";
import { jsonToUpdate } from "@/lib/editor/content";

export async function getTemplate(catalogKey: string): Promise<JSONContent> {
  const override = await db.templateVersion.findFirst({
    where: { catalogKey },
    orderBy: { createdAt: "desc" },
  });
  return override ? (override.content as JSONContent) : templateContent(catalogKey);
}

export async function createDocument(input: {
  catalogKey: string;
  productId?: string | null;
  traceItemId?: string | null;
  title?: string;
  actor: Actor;
}) {
  const entry = catalogByKey.get(input.catalogKey);
  if (!entry && input.catalogKey !== CUSTOM_KEY) throw new Error("Unknown document type");

  const productId = entry?.scope === "company" ? null : (input.productId ?? null);
  if (entry?.scope === "product" && !productId) throw new Error("Choose a product first.");
  const product = productId ? await db.product.findUniqueOrThrow({ where: { id: productId } }) : null;

  const prefix = `${product?.code ?? "QMS"}-${entry?.abbr ?? "DOC"}`;
  const content = await getTemplate(input.catalogKey);
  const update = jsonToUpdate(content);

  return db.$transaction(async (tx) => {
    // Serialize numbering per prefix so two people can't get the same number.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
    const count = await tx.document.count({ where: { code: { startsWith: `${prefix}-` } } });
    const code = `${prefix}-${String(count + 1).padStart(3, "0")}`;
    const title = input.title?.trim() || entry?.title || "Untitled document";

    const doc = await tx.document.create({
      data: {
        code,
        title,
        catalogKey: input.catalogKey,
        productId,
        traceItemId: input.traceItemId ?? null,
        createdById: input.actor.id,
      },
    });
    await tx.documentUpdate.create({
      data: { documentId: doc.id, userId: input.actor.id, data: Buffer.from(update) },
    });
    await writeAuditLog(tx, {
      entityType: "Document",
      entityId: doc.id,
      action: AuditAction.CREATE,
      actor: input.actor,
      afterState: { code, title, catalogKey: input.catalogKey, productId },
    });
    return doc;
  });
}

export function getDocument(id: string) {
  return db.document.findUnique({
    where: { id },
    include: {
      product: true,
      createdBy: { select: { fullName: true } },
      traceItem: { select: { id: true, itemType: true, humanCode: true, title: true } },
      rounds: {
        orderBy: { submittedAt: "desc" },
        include: {
          submittedBy: { select: { id: true, fullName: true } },
          approver: { select: { id: true, fullName: true } },
          assignments: {
            orderBy: { function: "asc" },
            include: { reviewer: { select: { id: true, fullName: true } } },
          },
        },
      },
    },
  });
}

export type DocumentDetail = NonNullable<Awaited<ReturnType<typeof getDocument>>>;

export function getSignatures(roundIds: string[]) {
  return db.eSignature.findMany({
    where: { entityType: "ReviewRound", entityId: { in: roundIds } },
    include: { signer: { select: { fullName: true, username: true } } },
    orderBy: { signedAt: "asc" },
  });
}

export function listDocuments(where: { productId?: string | null; traceItemId?: string } = {}) {
  return db.document.findMany({
    where,
    orderBy: { code: "asc" },
    include: {
      product: { select: { name: true } },
      rounds: { where: { outcome: RoundOutcome.APPROVED }, orderBy: { submittedAt: "desc" }, take: 1 },
    },
  });
}

/** Every roadmap entry for one product with its documents and applicability. */
export async function getDesignFile(productId: string) {
  const product = await db.product.findUniqueOrThrow({
    where: { id: productId },
    include: { applicability: { include: { setBy: { select: { fullName: true } } } } },
  });
  const documents = await db.document.findMany({
    where: { OR: [{ productId }, { productId: null, traceItemId: null }] },
    orderBy: { code: "asc" },
  });
  const overrides = new Map(product.applicability.map((a) => [a.catalogKey, a]));

  const rows = CATALOG.map((entry) => {
    const override = overrides.get(entry.key);
    return {
      entry,
      override,
      applicable: override ? override.applicable : appliesByDefault(entry, product),
      documents: documents.filter((d) => d.catalogKey === entry.key),
    };
  });
  const custom = documents.filter((d) => d.catalogKey === CUSTOM_KEY && d.productId === productId);
  return { product, rows, custom };
}

export function progressOf(
  rows: { applicable: boolean; documents: { status: DocumentStatus }[] }[]
) {
  const required = rows.filter((r) => r.applicable);
  const live = (d: { status: DocumentStatus }) => d.status !== DocumentStatus.OBSOLETE;
  const approved = required.filter((r) => {
    const docs = r.documents.filter(live);
    return docs.length > 0 && docs.every((d) => d.status === DocumentStatus.APPROVED);
  }).length;
  const started = required.filter((r) => r.documents.some(live)).length - approved;
  return { required: required.length, approved, started, missing: required.length - approved - started };
}

/** What is waiting on this user. */
export async function getMyWork(userId: string) {
  const [reviews, approvals, returned, drafts] = await Promise.all([
    db.reviewAssignment.findMany({
      where: { reviewerId: userId, verdict: null, round: { outcome: RoundOutcome.PENDING } },
      include: { round: { include: { document: true, submittedBy: true } } },
      orderBy: { round: { submittedAt: "asc" } },
    }),
    db.reviewRound.findMany({
      where: {
        approverId: userId,
        outcome: RoundOutcome.PENDING,
        document: { status: DocumentStatus.PENDING_APPROVAL },
      },
      include: { document: true, submittedBy: true },
      orderBy: { submittedAt: "asc" },
    }),
    db.document.findMany({
      where: {
        status: DocumentStatus.DRAFT,
        rounds: {
          some: {
            submittedById: userId,
            outcome: { in: [RoundOutcome.CHANGES_REQUESTED, RoundOutcome.REJECTED] },
          },
        },
      },
      include: { rounds: { orderBy: { submittedAt: "desc" }, take: 1 } },
    }),
    db.document.findMany({
      where: { status: DocumentStatus.DRAFT, updates: { some: { userId } } },
      orderBy: { updatedAt: "desc" },
      take: 8,
      include: { product: { select: { name: true } } },
    }),
  ]);

  return {
    reviews,
    approvals,
    // Only those whose latest submission was sent back.
    returned: returned.filter(
      (d) =>
        d.rounds[0]?.submittedById === userId &&
        (d.rounds[0].outcome === RoundOutcome.CHANGES_REQUESTED ||
          d.rounds[0].outcome === RoundOutcome.REJECTED)
    ),
    drafts,
  };
}

export async function countMyActions(userId: string) {
  const { reviews, approvals, returned } = await getMyWork(userId);
  return reviews.length + approvals.length + returned.length;
}
