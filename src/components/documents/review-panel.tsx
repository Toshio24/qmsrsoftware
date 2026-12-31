import { db } from "@/lib/server/db";
import { ActionForm, PasswordField } from "@/components/action-form";
import {
  approvalAction,
  retireAction,
  reviewAction,
  reviseAction,
  withdrawAction,
} from "@/app/(shell)/documents/actions";
import { getSignatures, type DocumentDetail } from "@/lib/server/documents/repository";
import { getDraftProblems, protocolBlocker, revisionEditors } from "@/lib/server/documents/workflow";
import { canApprove, canEdit, canManageQuality } from "@/lib/domain/roles";
import { revisionLabel } from "@/lib/ddf/catalog";
import { formatDateTime } from "@/lib/domain/format";
import type { SessionUser } from "@/lib/auth/session";
import { SubmitForm } from "./submit-form";
import { SignatureList } from "./signature-list";

export async function ReviewPanel({ doc, user }: { doc: DocumentDetail; user: SessionUser }) {
  const pending = doc.rounds.find((r) => r.outcome === "PENDING");
  const approved = doc.rounds.find((r) => r.outcome === "APPROVED");
  const lastClosed = doc.rounds.find((r) => r.outcome !== "PENDING");
  const shown = pending ?? (doc.status === "DRAFT" ? undefined : approved);
  const signatures = shown ? await getSignatures([shown.id]) : [];

  if (doc.status === "DRAFT") {
    const [people, blocker, problems, editors] = await Promise.all([
      db.user.findMany({
        where: { isActive: true, id: { not: user.id }, role: { not: "AUDITOR_READONLY" } },
        orderBy: { fullName: "asc" },
      }),
      protocolBlocker(doc),
      getDraftProblems(doc.id),
      revisionEditors(doc.id),
    ]);
    const empty = problems.emptySections;
    const approvers = people.filter((p) => canApprove(p.role) && !editors.has(p.id));
    const sentBack =
      lastClosed && (lastClosed.outcome === "CHANGES_REQUESTED" || lastClosed.outcome === "REJECTED")
        ? lastClosed
        : null;

    return (
      <div className="flex flex-col gap-4">
        {sentBack && (
          <div className="panel border-amber-400 p-3 text-sm">
            <p className="font-semibold">
              {sentBack.outcome === "REJECTED" ? "Rejected by the approver" : "Changes requested"}
            </p>
            {sentBack.assignments
              .filter((a) => a.comment)
              .map((a) => (
                <p key={a.id} className="mt-1">
                  <span className="font-medium">{a.reviewer.fullName}:</span> {a.comment}
                </p>
              ))}
            {sentBack.outcome === "REJECTED" && (
              <p className="mt-1">
                <span className="font-medium">{sentBack.approver.fullName}:</span> {sentBack.closingComment}
              </p>
            )}
          </div>
        )}
        {!canEdit(user.role) ? (
          <p className="text-sm text-muted">This draft has not been submitted for review.</p>
        ) : blocker ? (
          <p className="panel p-3 text-sm">{blocker}</p>
        ) : (
          <>
            {problems.suggestions && (
              <p className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                There are suggested changes waiting. Accept or reject them all before submitting.
              </p>
            )}
            {empty.length > 0 && (
              <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                <p className="font-medium">
                  {empty.length} section{empty.length === 1 ? " is" : "s are"} still empty
                </p>
                <p className="mt-0.5">{empty.join(", ")}. Fill them in, or write why they don’t apply.</p>
              </div>
            )}
            {people.length === 0 || approvers.length === 0 ? (
              <p className="panel p-3 text-sm">
                Submitting needs at least one other person to review and a final approver who hasn’t written in this
                revision. An administrator can add people under Users.
              </p>
            ) : (
              <SubmitForm documentId={doc.id} reviewers={people} approvers={approvers} />
            )}
          </>
        )}
        {canManageQuality(user.role) && <Retire documentId={doc.id} />}
      </div>
    );
  }

  const myAssignment = pending?.assignments.find((a) => a.reviewerId === user.id && !a.verdict);

  return (
    <div className="flex flex-col gap-4">
      {shown && (
        <div className="text-sm">
          <p className="font-semibold">Rev. {revisionLabel(shown.revisionNumber)}</p>
          <p className="mt-1 whitespace-pre-wrap">{shown.changeSummary}</p>
          <p className="mt-1 text-xs text-muted">
            Submitted by {shown.submittedBy.fullName}, {formatDateTime(shown.submittedAt)}
          </p>
        </div>
      )}

      {pending && (
        <ul className="panel divide-y divide-line text-sm">
          {pending.assignments.map((a) => (
            <li key={a.id} className="flex justify-between gap-2 px-3 py-2">
              <span>
                {a.reviewer.fullName}
                <span className="block text-xs text-muted">{a.function}</span>
              </span>
              <span className="text-xs font-medium">{a.verdict === "APPROVED" ? "Signed" : "Waiting"}</span>
            </li>
          ))}
          <li className="flex justify-between gap-2 px-3 py-2">
            <span>
              {pending.approver.fullName}
              <span className="block text-xs text-muted">Final approver</span>
            </span>
            <span className="text-xs font-medium">
              {doc.status === "PENDING_APPROVAL" ? "Their turn" : "After reviews"}
            </span>
          </li>
        </ul>
      )}

      {doc.status === "IN_REVIEW" && pending && myAssignment && (
        <div className="panel p-3">
          <p className="mb-2 text-sm font-semibold">Your {myAssignment.function} review</p>
          <ActionForm action={reviewAction.bind(null, pending.id)} submit="Sign my decision">
            <Decision approve={["APPROVED", "I agree with this document"]} reject={["CHANGES_REQUESTED", "Request changes"]} />
          </ActionForm>
        </div>
      )}

      {doc.status === "PENDING_APPROVAL" && pending?.approverId === user.id && (
        <div className="panel p-3">
          <p className="mb-2 text-sm font-semibold">Final approval</p>
          <ActionForm action={approvalAction.bind(null, pending.id)} submit="Sign my decision">
            <Decision approve={["approve", "Approve and release"]} reject={["reject", "Reject back to draft"]} />
          </ActionForm>
        </div>
      )}

      {signatures.length > 0 && (
        <div className="panel overflow-x-auto">
          <SignatureList signatures={signatures} />
        </div>
      )}

      {pending && (pending.submittedById === user.id || canManageQuality(user.role)) && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">Withdraw this submission</summary>
          <ActionForm
            action={withdrawAction.bind(null, doc.id)}
            submit="Withdraw to draft"
            submitClass="btn-danger"
            className="mt-2"
          >
            <label className="font-medium">
              Reason
              <input name="reason" required className="input mt-1" />
            </label>
          </ActionForm>
        </details>
      )}

      {doc.status === "APPROVED" && canEdit(user.role) && (
        <details className="panel p-3 text-sm">
          <summary className="cursor-pointer font-medium">Start Rev. {revisionLabel(doc.revisionNumber + 1)}</summary>
          <ActionForm action={reviseAction.bind(null, doc.id)} submit="Open new revision" className="mt-2">
            <label className="font-medium">
              Reason for change (reference the ECO if there is one)
              <input name="reason" required className="input mt-1" />
            </label>
          </ActionForm>
          <p className="mt-2 text-xs text-muted">The approved revision stays on record and keeps its signatures.</p>
        </details>
      )}

      {doc.status === "APPROVED" && canManageQuality(user.role) && <Retire documentId={doc.id} />}
    </div>
  );
}

function Retire({ documentId }: { documentId: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted">Make obsolete</summary>
      <ActionForm
        action={retireAction.bind(null, documentId)}
        submit="Sign and make obsolete"
        submitClass="btn-danger"
        className="mt-2"
      >
        <label className="font-medium">
          Reason
          <input name="reason" required className="input mt-1" />
        </label>
        <PasswordField />
      </ActionForm>
    </details>
  );
}

function Decision({ approve, reject }: { approve: [string, string]; reject: [string, string] }) {
  return (
    <>
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="sr-only">Decision</legend>
        {[approve, reject].map(([value, label]) => (
          <label key={value} className="flex items-center gap-2">
            <input type="radio" name="verdict" value={value} required />
            {label}
          </label>
        ))}
      </fieldset>
      <label className="text-sm font-medium">
        Comment (required when sending back)
        <textarea name="comment" className="input mt-1 min-h-16" />
      </label>
      <PasswordField />
    </>
  );
}
