import Link from "next/link";
import { notFound } from "next/navigation";
import { diffWordsWithSpace } from "diff";
import { ArrowLeft } from "lucide-react";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/auth/session";
import { getDocument, getSignatures } from "@/lib/server/documents/repository";
import { getHistory, type BlockChange } from "@/lib/server/documents/history";
import { revisionLabel } from "@/lib/ddf/catalog";
import { canEdit } from "@/lib/domain/roles";
import { formatDateTime } from "@/lib/domain/format";
import { NameVersion } from "@/components/documents/history-actions";
import { SignatureList } from "@/components/documents/signature-list";

const OUTCOME: Record<string, string> = {
  PENDING: "Open",
  APPROVED: "Approved",
  CHANGES_REQUESTED: "Changes requested",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

function Change({ change }: { change: BlockChange }) {
  if (change.before === change.after) {
    return <p className="text-sm text-muted">Formatting changed: {change.after.slice(0, 120)}</p>;
  }
  return (
    <p className="text-sm whitespace-pre-wrap">
      {diffWordsWithSpace(change.before, change.after).map((part, i) =>
        part.added ? (
          <ins key={i} className="rounded bg-green-100 no-underline dark:bg-green-950">
            {part.value}
          </ins>
        ) : part.removed ? (
          <del key={i} className="rounded bg-red-100 dark:bg-red-950">
            {part.value}
          </del>
        ) : (
          // Long unchanged stretches are context only.
          <span key={i}>
            {part.value.length > 160 ? `${part.value.slice(0, 70)} … ${part.value.slice(-70)}` : part.value}
          </span>
        )
      )}
    </p>
  );
}

export default async function HistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const doc = await getDocument(id);
  if (!doc) notFound();

  const [entries, checkpoints, signatures] = await Promise.all([
    getHistory(id),
    db.documentCheckpoint.findMany({ where: { documentId: id }, include: { createdBy: true } }),
    getSignatures(doc.rounds.map((r) => r.id)),
  ]);
  const editable = doc.status === "DRAFT" && canEdit(user.role);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Link href={`/documents/${id}`} className="link inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="h-3.5 w-3.5" />
          {doc.code}
        </Link>
        <h1 className="page-title mt-1">History of {doc.title}</h1>
      </div>

      {doc.rounds.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Submissions and signatures</h2>
          {doc.rounds.map((round) => (
            <details key={round.id} className="panel">
              <summary className="flex cursor-pointer flex-wrap gap-x-3 px-3 py-2 text-sm">
                <span className="font-medium">Rev. {revisionLabel(round.revisionNumber)}</span>
                <span>{OUTCOME[round.outcome]}</span>
                <span className="text-muted">{formatDateTime(round.submittedAt)}</span>
                <span className="w-full text-muted">{round.changeSummary}</span>
              </summary>
              <div className="border-t border-line">
                <SignatureList signatures={signatures.filter((s) => s.entityId === round.id)} />
                {round.closingComment && <p className="px-3 py-2 text-sm">Closing note: {round.closingComment}</p>}
                <p className="px-3 py-2 text-xs break-all text-muted">SHA-256 of signed content: {round.contentHash}</p>
                <Link href={`/documents/${id}/print?round=${round.id}`} className="link block px-3 pb-2 text-sm">
                  View this submitted copy
                </Link>
              </div>
            </details>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">Edits</h2>
        <p className="text-sm text-muted">
          Recorded automatically for the signed-in person. Entries cannot be changed or deleted.
        </p>
        {entries.map((entry) => (
          <article key={entry.updateId} className="panel">
            <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <p className="text-sm">
                <span className="font-semibold">{entry.userName}</span>{" "}
                <span className="text-muted">
                  {entry.created ? "created the document, " : "edited, "}
                  {formatDateTime(entry.endedAt)}
                </span>
                {checkpoints
                  .filter((c) => c.updateId.toString() === entry.updateId)
                  .map((c) => (
                    <span
                      key={c.id}
                      title={`Named by ${c.createdBy.fullName}`}
                      className="badge ml-2 bg-accent-100 text-accent-700 dark:bg-accent-700/30 dark:text-accent-100"
                    >
                      {c.name}
                    </span>
                  ))}
              </p>
              <span className="flex flex-wrap items-center gap-1">
                {canEdit(user.role) && <NameVersion documentId={id} updateId={entry.updateId} />}
                <Link href={`/documents/${id}/print?at=${entry.updateId}`} className="btn btn-ghost btn-sm">
                  View
                </Link>
                {editable && (
                  <Link href={`/documents/${id}?restore=${entry.updateId}`} className="btn btn-ghost btn-sm">
                    Restore
                  </Link>
                )}
              </span>
            </header>
            {!entry.created && (
              <details className="border-t border-line px-3 py-2">
                <summary className="cursor-pointer text-xs text-muted">
                  {entry.changes.length} change{entry.changes.length === 1 ? "" : "s"}
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  {entry.changes.map((change, i) => (
                    <Change key={i} change={change} />
                  ))}
                </div>
              </details>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
