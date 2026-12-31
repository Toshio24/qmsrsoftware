// Reading and appending the document update log. Used by the sync server and the
// web app, so it must not import anything Next-specific.

import * as Y from "yjs";
import { db } from "@/lib/server/db";
import { SESSION_IDLE_TIMEOUT_MINUTES } from "@/lib/auth/constants";

type TxClient = Parameters<Parameters<typeof db.$transaction>[0]>[0];
export type Client = typeof db | TxClient;

export async function loadYDoc(documentId: string, client: Client = db, upToId?: bigint): Promise<Y.Doc> {
  const rows = await client.documentUpdate.findMany({
    where: { documentId, ...(upToId !== undefined ? { id: { lte: upToId } } : {}) },
    orderBy: { id: "asc" },
    select: { data: true },
  });
  const ydoc = new Y.Doc();
  // Applied in one transaction: merging the log first grows with the square of
  // its length, and a document gains an entry with every keystroke.
  ydoc.transact(() => rows.forEach((row) => Y.applyUpdate(ydoc, row.data)));
  return ydoc;
}

/** Takes the row lock that serializes editing against submission for review. */
export async function lockDocument(tx: TxClient, documentId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "documents" WHERE "id" = ${documentId} FOR UPDATE`;
}

export class EditRejected extends Error {}

/** Persists one user's change. Throws if that user may not edit right now. */
export async function appendUpdate(input: {
  documentId: string;
  userId: string;
  sessionId: string;
  update: Uint8Array;
}): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockDocument(tx, input.documentId);

    const now = new Date();
    const session = await tx.session.findUnique({
      where: { id: input.sessionId },
      include: { user: { select: { isActive: true, role: true, forcePasswordReset: true } } },
    });
    const idleLimit = now.getTime() - SESSION_IDLE_TIMEOUT_MINUTES * 60_000;
    if (
      !session ||
      session.userId !== input.userId ||
      session.expiresAt < now ||
      session.lastActivityAt.getTime() < idleLimit ||
      !session.user.isActive ||
      session.user.forcePasswordReset ||
      session.user.role === "AUDITOR_READONLY"
    ) {
      throw new EditRejected("Your session no longer allows editing.");
    }

    const doc = await tx.document.findUnique({
      where: { id: input.documentId },
      select: { status: true },
    });
    if (doc?.status !== "DRAFT") throw new EditRejected("This document is locked.");

    await tx.documentUpdate.create({
      data: { documentId: input.documentId, userId: input.userId, data: Buffer.from(input.update) },
    });
    await tx.document.update({ where: { id: input.documentId }, data: { updatedAt: now } });
    // Typing counts as activity, so the web session doesn't time out under an author.
    if (now.getTime() - session.lastActivityAt.getTime() > 60_000) {
      await tx.session.update({ where: { id: session.id }, data: { lastActivityAt: now } });
    }
  });
}
