import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AuditChecklist } from "@/components/audit-checklist";
import { StatusBadge } from "@/components/status-badge";
import { requireUser } from "@/lib/auth/session";
import { canEdit } from "@/lib/domain/roles";
import { CONTACT_METHODS, CRITERIA, QUESTIONS, VENDOR_KINDS, openItems, scoreOf } from "@/lib/domain/vendors";
import { SUPPLIER_CATALOG } from "@/lib/ddf/catalog";
import { formatDate } from "@/lib/domain/format";
import { contactLog, evaluationHistory, listVendors, supplierDocuments } from "@/lib/server/vendors";
import { createDocumentAction } from "@/app/(shell)/documents/actions";
import { addAuditAction, addContactAction, saveEvaluationAction } from "../actions";

export default async function VendorPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [vendor] = await listVendors(id);
  if (!vendor) notFound();
  const [documents, history, contacts] = await Promise.all([supplierDocuments(id), evaluationHistory(id), contactLog(id)]);

  const writable = canEdit(user.role) && !vendor.retired;
  const { scores, answers, kind } = vendor.evaluation;
  const score = scoreOf(scores);
  const open = openItems({ evaluation: vendor.evaluation, audits: vendor.audits, today: new Date().toISOString().slice(0, 10) });
  const record = `/items/suppliers/${id}`;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Link href="/vendors" className="link text-sm">
          All vendors
        </Link>
        <h1 className="page-title break-words">{vendor.name}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
          <span className="font-mono">{vendor.code}</span>
          <StatusBadge status={vendor.approval} />
          <span>{score.scored ? `Score ${score.total} of 100` : "Not scored yet"}</span>
          <Link href={record} className="link">
            Change approval status, contacts or dates
          </Link>
        </p>
        {vendor.retired && <p className="mt-2 text-sm">This vendor is retired and can&rsquo;t be changed.</p>}
      </div>

      <section className="panel p-4 text-sm">
        <h2 className="mb-1 font-semibold">Still missing</h2>
        {open.length === 0 ? (
          <p>Nothing. Keep the certificate and audit current.</p>
        ) : (
          <ul className="list-disc pl-5">
            {open.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        )}
        {vendor.approval === "APPROVED" && open.length > 0 && (
          <p className="mt-2 font-medium text-red-700 dark:text-red-400">
            This vendor is marked approved while these are still open.
          </p>
        )}
      </section>

      <section className="panel p-4 text-sm">
        <h2 className="mb-2 font-semibold">Contact log</h2>
        {answers.email && (
          <p className="mb-2">
            <a className="link" href={`mailto:${answers.email}`}>
              Email {answers.contactName || answers.email}
            </a>
          </p>
        )}
        <ul className="mb-3 flex flex-col gap-2">
          {contacts.map((c) => (
            <li key={c.id}>
              <span className="font-medium">
                {c.date.toISOString().slice(0, 10)}, {c.method.toLowerCase()}
              </span>
              <span className="text-muted"> by {c.createdBy.fullName}</span>
              <span className="block whitespace-pre-wrap break-words">{c.summary}</span>
            </li>
          ))}
          {contacts.length === 0 && <li className="text-muted">Nothing logged yet.</li>}
        </ul>
        {writable && (
          <ActionForm
            key={contacts.length}
            action={addContactAction.bind(null, id)}
            submit="Add to log"
            submitClass="btn-secondary btn-sm"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="font-medium">
                Date
                <input name="date" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} className="input mt-1" />
              </label>
              <label className="font-medium">
                How
                <select name="method" className="input mt-1">
                  {CONTACT_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="font-medium">
              What was said or sent
              <textarea name="summary" required maxLength={4000} rows={2} className="input mt-1" />
            </label>
          </ActionForm>
        )}
      </section>

      <section className="panel p-4 text-sm">
        <h2 className="mb-2 font-semibold">Documents and audits</h2>
        <ul className="mb-3 flex flex-col gap-1">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-2">
              <Link href={`/documents/${d.id}`} className="link">
                {d.code} {d.title}
              </Link>
              <StatusBadge status={d.status} />
            </li>
          ))}
          {vendor.audits.map((a) => (
            <li key={a.id}>
              <Link href={`/items/supplier-audits/${a.id}`} className="link">
                {a.code}
              </Link>{" "}
              audit on {a.date}
              {a.score !== null && `, score ${a.score}`}
              {a.gaps && ", has gaps to fix"}
            </li>
          ))}
          {documents.length + vendor.audits.length === 0 && <li className="text-muted">None yet.</li>}
        </ul>
        {writable && (
          <div className="flex flex-wrap items-start gap-2">
            {SUPPLIER_CATALOG.filter((e) => e.kind !== "sop").map((entry) => (
              <ActionForm
                key={entry.key}
                action={createDocumentAction}
                submit={`New ${entry.title.toLowerCase()}`}
                submitClass="btn-secondary btn-sm"
                className="items-start gap-1"
              >
                <input type="hidden" name="catalogKey" value={entry.key} />
                <input type="hidden" name="traceItemId" value={id} />
                <input type="hidden" name="title" value={`${entry.title}: ${vendor.name}`.slice(0, 200)} />
              </ActionForm>
            ))}
          </div>
        )}
        {writable && (
          <details className="mt-3">
            <summary className="link cursor-pointer">Audit this vendor (checklist)</summary>
            <ActionForm
              key={vendor.audits.length}
              action={addAuditAction.bind(null, id)}
              submit="Save audit"
              className="mt-3"
            >
              <label className="font-medium">
                Date
                <input name="auditDate" type="date" required className="input mt-1" />
              </label>
              <label className="font-medium">
                Type
                <select name="auditType" className="input mt-1">
                  <option value="ONSITE">Onsite</option>
                  <option value="REMOTE">Remote</option>
                  <option value="DOCUMENT_REVIEW">Document review</option>
                </select>
              </label>
              <AuditChecklist />
              <label className="font-medium">
                Overall notes (optional)
                <textarea name="findings" maxLength={4000} rows={3} className="input mt-1" />
              </label>
            </ActionForm>
          </details>
        )}
      </section>

      <ActionForm
        action={saveEvaluationAction.bind(null, id, vendor.version)}
        submit="Save assessment"
        done="Saved."
        // Readers get the same page with nothing to change or save.
        className={writable ? "gap-6" : "gap-6 [&>button]:hidden"}
      >
        <fieldset key={vendor.version} disabled={!writable} className="flex flex-col gap-6">
          <section className="panel flex flex-col gap-3 p-4">
            <label className="text-sm font-medium">
              Kind of vendor
              <select name="kind" defaultValue={kind} className="input mt-1">
                {Object.entries(VENDOR_KINDS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {[
            { title: "Stage and contact", tracking: true },
            { title: "What they told you", tracking: false },
          ].map((group) => (
          <section key={group.title} className="panel flex flex-col gap-3 p-4">
            <h2 className="font-semibold">{group.title}</h2>
            {QUESTIONS.filter((q) => !!q.tracking === group.tracking).map((q) => {
              const name = `answer:${q.key}`;
              return (
                <label key={q.key} className="text-sm font-medium">
                  {q.label}
                  {q.kind === "choice" ? (
                    <select name={name} defaultValue={answers[q.key] ?? ""} className="input mt-1">
                      <option value="">Unanswered</option>
                      {q.options!.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : q.kind === "long" ? (
                    <textarea name={name} defaultValue={answers[q.key]} maxLength={4000} rows={2} className="input mt-1" />
                  ) : (
                    <input
                      name={name}
                      type={q.kind}
                      defaultValue={answers[q.key]}
                      maxLength={q.kind === "date" ? undefined : 4000}
                      className="input mt-1"
                    />
                  )}
                </label>
              );
            })}
          </section>
          ))}

          <section className="panel flex flex-col gap-3 p-4">
            <h2 className="font-semibold">Scorecard (1 is worst, 5 is best)</h2>
            {CRITERIA.map((c) => (
              <label key={c.key} className="grid items-center gap-1 text-sm sm:grid-cols-[1fr_8rem]">
                <span>
                  <span className="font-medium">
                    {c.label} ({c.weight}%)
                  </span>
                  <span className="block text-xs text-muted">
                    1: {c.low}. 5: {c.high}.
                  </span>
                </span>
                <select name={`score:${c.key}`} defaultValue={scores[c.key] ?? ""} className="input">
                  <option value="">Not scored</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </section>

        </fieldset>
      </ActionForm>

      {history.length > 0 && (
        <section className="text-sm text-muted">
          <h2 className="font-semibold">History</h2>
          <ul>
            {history.map((h) => (
              <li key={h.versionNumber}>
                Version {h.versionNumber} saved by {h.createdBy.fullName}, {formatDate(h.createdAt)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
