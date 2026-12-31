import { SyncPanel } from "@/components/documents/sync-panel";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { History, Printer } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { SESSION_COOKIE_NAME } from "@/lib/auth/constants";
import { getDocument } from "@/lib/server/documents/repository";
import { listComments } from "@/lib/server/documents/comments";
import { createCollabToken } from "@/lib/collab/token";
import { loadYDoc } from "@/lib/collab/store";
import { ydocToJSON } from "@/lib/editor/content";
import { catalogByKey, ELEMENTS, SUPPLIER_ELEMENT, revisionLabel } from "@/lib/ddf/catalog";
import { getItemTypeConfig, DESIGN_CONTROL_TYPES, RISK_MANAGEMENT_TYPES } from "@/lib/domain/itemTypes";
import { canEdit } from "@/lib/domain/roles";
import { db } from "@/lib/server/db";
import { StatusBadge } from "@/components/status-badge";
import { DocumentWorkspace } from "@/components/documents/workspace";
import { ReviewPanel } from "@/components/documents/review-panel";
import { TraceCell } from "@/components/documents/trace-links";
import { getDocumentTrace } from "@/lib/server/documents/links";
import { TitleEditor } from "@/components/documents/title-editor";

const STEPS = [
  ["DRAFT", "Draft"],
  ["IN_REVIEW", "Review"],
  ["PENDING_APPROVAL", "Final approval"],
  ["APPROVED", "Approved"],
] as const;

export default async function DocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ restore?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { restore } = await searchParams;
  const doc = await getDocument(id);
  if (!doc) notFound();

  const entry = catalogByKey.get(doc.catalogKey);
  const element = [...ELEMENTS, SUPPLIER_ELEMENT].find((e) => e.clause === entry?.clause);
  const comments = await listComments(id);
  const pending = doc.rounds.find((r) => r.outcome === "PENDING");
  const approved = doc.rounds.find((r) => r.outcome === "APPROVED");
  const editing = doc.status === "DRAFT" && canEdit(user.role);
  const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)!.value;
  const review = <ReviewPanel doc={doc} user={user} />;
  const traceability = await getDocumentTrace(doc.productId);
  const users = await db.user.findMany({ select: { id: true, fullName: true } });
  const common = {
    people: Object.fromEntries(users.map((u) => [u.id, u.fullName])),
    documentId: doc.id,
    comments,
    canComment: canEdit(user.role),
    recordTypes: [...DESIGN_CONTROL_TYPES, ...RISK_MANAGEMENT_TYPES].map((type) => ({
      type,
      label: getItemTypeConfig(type).pluralLabel,
    })),
    review,
    trace: (
      <div className="flex flex-col gap-3">
        {doc.productId && canEdit(user.role) && doc.status !== "OBSOLETE" && <SyncPanel documentId={doc.id} />}
        {(["to", "from"] as const).map((direction) => (
          <section key={direction} className="panel flex flex-col gap-2 p-3">
            <h2 className="text-sm font-semibold">{direction === "to" ? "Traces to" : "Traced from"}</h2>
            <TraceCell
              doc={doc}
              direction={direction}
              documents={traceability.documents}
              links={traceability.links}
              canEdit={canEdit(user.role)}
            />
          </section>
        ))}
        <Link href="/matrix?view=documents" className="link text-sm">
          Open the full traceability matrix
        </Link>
      </div>
    ),
    traceCount: traceability.links.filter((l) => l.sourceId === doc.id || l.targetId === doc.id).length,
  };

  let workspace: React.ReactNode;
  if (editing) {
    const restoreContent =
      restore && /^\d{1,18}$/.test(restore)
        ? { updateId: restore, content: ydocToJSON(await loadYDoc(id, undefined, BigInt(restore))) }
        : undefined;
    workspace = (
      <DocumentWorkspace
        {...common}
        mode="edit"
        title={doc.title}
        collabUrl={process.env.COLLAB_URL ?? "ws://localhost:1234"}
        token={createCollabToken({ documentId: id, userId: user.id, sessionId })}
        user={{ id: user.id, name: user.fullName }}
        restore={restoreContent}
      />
    );
  } else {
    // What's under review or approved is shown exactly as it was signed.
    const round = pending ?? (doc.status === "DRAFT" ? undefined : approved);
    const compare =
      pending && approved
        ? {
            before: {
              label: `Controlled copy: Rev. ${revisionLabel(approved.revisionNumber)}`,
              title: approved.title,
              content: approved.content as object,
            },
            after: {
              label: `For approval: Rev. ${revisionLabel(pending.revisionNumber)}`,
              title: pending.title,
              content: pending.content as object,
            },
          }
        : undefined;
    workspace = (
      <DocumentWorkspace
        {...common}
        compare={compare}
        mode="read"
        title={round?.title ?? doc.title}
        content={(round?.content as object) ?? ydocToJSON(await loadYDoc(id))}
      />
    );
  }

  const step = STEPS.findIndex(([status]) => status === doc.status);

  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
            <Link href={element === SUPPLIER_ELEMENT ? "/vendors" : doc.productId || entry?.scope === "company" ? "/design-file" : "/documents"} className="link">
              {doc.product?.name ?? "Company"}
            </Link>
            <span className="font-mono">{doc.code}</span>
            <span>Rev. {revisionLabel(doc.revisionNumber)}</span>
            {element && (
              <span>
                ISO 13485 §{element.clause} {element.title}
              </span>
            )}
            {doc.traceItem && (
              <Link
                className="link"
                href={`/items/${getItemTypeConfig(doc.traceItem.itemType).slug}/${doc.traceItem.id}`}
              >
                Attached to {doc.traceItem.humanCode}
              </Link>
            )}
          </p>
          {editing ? (
            <TitleEditor key={doc.title} documentId={doc.id} title={doc.title} />
          ) : (
            <p className="page-title break-words">{doc.title}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {approved && doc.status !== "APPROVED" && doc.status !== "OBSOLETE" && (
            <Link href={`/documents/${id}/print?round=${approved.id}`} className="link text-sm">
              Approved Rev. {revisionLabel(approved.revisionNumber)}
            </Link>
          )}
          <Link href={`/documents/${id}/history`} className="btn btn-secondary">
            <History className="h-4 w-4" />
            History
          </Link>
          <Link href={`/documents/${id}/print`} className="btn btn-secondary">
            <Printer className="h-4 w-4" />
            Print or PDF
          </Link>
        </div>
      </header>

      {doc.status === "OBSOLETE" ? (
        <StatusBadge status="OBSOLETE" className="self-start" />
      ) : (
        <ol className="flex flex-wrap gap-1 text-xs" aria-label="Document progress">
          {STEPS.map(([status, label], i) => (
            <li
              key={status}
              aria-current={i === step ? "step" : undefined}
              className={
                i === step
                  ? "badge bg-accent-600 text-white"
                  : i < step
                    ? "badge bg-accent-100 text-accent-700 dark:bg-accent-700/30 dark:text-accent-100"
                    : "badge border border-line text-muted"
              }
            >
              {label}
            </li>
          ))}
        </ol>
      )}

      {/* The key remounts the editor when the document moves between states. */}
      <div key={`${doc.status}-${doc.revisionNumber}`}>{workspace}</div>
    </div>
  );
}
