// Real-time sync server. Run with `npm run collab` (needs DATABASE_URL and
// SESSION_SECRET, the same values the web app uses).
//
// Guarantees:
//  - a change is written to the database, stamped with the authenticated user,
//    BEFORE it is applied or acknowledged;
//  - only DRAFT documents accept changes.

import "dotenv/config";
import { Server } from "@hocuspocus/server";
import * as Y from "yjs";
import { verifyCollabToken } from "@/lib/collab/token";
import { appendUpdate, loadYDoc } from "@/lib/collab/store";
import { db } from "@/lib/server/db";
import { SESSION_IDLE_TIMEOUT_MINUTES } from "@/lib/auth/constants";
import { colorFor } from "@/lib/editor/color";

type Context = { userId: string; sessionId: string; name: string };

/** Status each open document had when its connections were authorized. */
const openStatus = new Map<string, string>();

const statusOf = async (id: string) =>
  (await db.document.findUnique({ where: { id }, select: { status: true } }))?.status;

const server = new Server<Context>({
  port: Number(process.env.PORT ?? process.env.COLLAB_PORT ?? 1234),
  quiet: true,
  // Presence names are cosmetic, but take them from the server anyway.
  async beforeHandleAwareness({ context, states }) {
    if (!context) return;
    for (const state of states.values()) {
      if (state.user) state.user = { name: context.name, color: colorFor(context.userId) };
    }
  },

  async onAuthenticate({ token, documentName, connectionConfig }) {
    const claims = verifyCollabToken(token);
    if (!claims || claims.documentId !== documentName) throw new Error("Not authorized");

    const session = await db.session.findUnique({
      where: { id: claims.sessionId },
      include: { user: true },
    });
    if (!session || session.userId !== claims.userId || !session.user.isActive || session.user.forcePasswordReset ||
        session.expiresAt < new Date() ||
        session.lastActivityAt.getTime() < Date.now() - SESSION_IDLE_TIMEOUT_MINUTES * 60_000) {
      throw new Error("Not authorized");
    }
    const status = await statusOf(documentName);
    if (!status) throw new Error("No such document");

    connectionConfig.readOnly = status !== "DRAFT" || session.user.role === "AUDITOR_READONLY";
    openStatus.set(documentName, status);
    return { userId: session.userId, sessionId: session.id, name: session.user.fullName };
  },

  async onLoadDocument({ documentName }) {
    return loadYDoc(documentName);
  },

  async beforeSync({ type, payload, document, documentName, connection, context }) {
    // 1 = sync step 2, 2 = update. Step 1 only asks for content.
    if (type === 0 || connection.readOnly) return;
    if (Y.snapshotContainsUpdate(Y.snapshot(document), payload)) return;
    await appendUpdate({
      documentId: documentName,
      userId: context.userId,
      sessionId: context.sessionId,
      update: payload,
    });
  },

  async onStateless({ payload, document }) {
    // Lets one client tell the others that comments changed.
    if (payload === "comments") document.broadcastStateless("comments");
  },

  async afterUnloadDocument({ documentName }) {
    openStatus.delete(documentName);
  },
});

// Writes are checked one by one, but someone signed out or deactivated would
// otherwise keep receiving everyone else's changes in a tab left open.
setInterval(async () => {
  try {
    const open = [...server.hocuspocus.documents.values()].flatMap((d) => d.getConnections());
    if (open.length === 0) return;
    const sessions = await db.session.findMany({
      where: {
        id: { in: open.map((c) => c.context.sessionId) },
        expiresAt: { gt: new Date() },
        lastActivityAt: { gt: new Date(Date.now() - SESSION_IDLE_TIMEOUT_MINUTES * 60_000) },
        user: { isActive: true },
      },
      select: { id: true },
    });
    const standing = new Set(sessions.map((s) => s.id));
    for (const connection of open) {
      if (!standing.has(connection.context.sessionId)) connection.close();
    }
  } catch (error) {
    console.error("session check failed", error);
  }
}, 5000);

// Submission and approval happen in the web app. When a document's status
// changes, tell everyone viewing it and make them re-authorize.
setInterval(async () => {
  try {
    if (openStatus.size === 0) return;
    const rows = await db.document.findMany({
      where: { id: { in: [...openStatus.keys()] } },
      select: { id: true, status: true },
    });
    for (const row of rows) {
      if (openStatus.get(row.id) === row.status) continue;
      openStatus.set(row.id, row.status);
      server.hocuspocus.documents.get(row.id)?.broadcastStateless("status");
      setTimeout(() => server.hocuspocus.closeConnections(row.id), 250);
    }
  } catch (error) {
    console.error("status check failed", error);
  }
}, 2000);

server.listen().then(() => console.log(`Sync server listening on ${server.webSocketURL}`));
