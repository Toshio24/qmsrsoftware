import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { CreateDocumentButton } from "@/components/documents/create-document-button";
import { StatusBadge } from "@/components/status-badge";
import { requireUser } from "@/lib/auth/session";
import { canEdit } from "@/lib/domain/roles";
import { CRITERIA, STAGES, VENDOR_KINDS, checksOf, openItems, scoreOf, stageOf, type VendorKind } from "@/lib/domain/vendors";
import { listVendors, supplierDocuments } from "@/lib/server/vendors";
import { cn } from "@/lib/utils";
import { addVendorAction } from "./actions";

export default async function VendorsPage({ searchParams }: { searchParams: Promise<{ kind?: string; stage?: string; view?: string }> }) {
  const user = await requireUser();
  const { kind: wanted, stage: wantedStage, view } = await searchParams;
  const compare = view === "compare";
  const [all, documents] = await Promise.all([listVendors(), supplierDocuments()]);
  const kinds = (Object.keys(VENDOR_KINDS) as VendorKind[]).filter((k) => all.some((v) => v.evaluation.kind === k));
  const kind = kinds.find((k) => k === wanted);
  const stage = compare ? undefined : STAGES.find((s) => s === wantedStage);
  const vendors = all.filter(
    (v) => (!kind || v.evaluation.kind === kind) && (!stage || stageOf(v.evaluation.answers) === stage)
  );
  // Whoever is due a follow-up soonest comes first.
  const due = [...vendors].sort((a, b) =>
    (a.evaluation.answers.followUp || "9999").localeCompare(b.evaluation.answers.followUp || "9999")
  );
  const link = (next: { view?: string; kind?: string; stage?: string }) => {
    const query = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1])).toString();
    return query ? `/vendors?${query}` : "/vendors";
  };
  const ranked = [...vendors].sort((a, b) => scoreOf(b.evaluation.scores).total - scoreOf(a.evaluation.scores).total);
  const today = new Date().toISOString().slice(0, 10);
  const sop = documents.find((d) => d.catalogKey === "sop-supplier" && d.status !== "OBSOLETE");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="page-title">Vendors</h1>
        <p className="text-sm text-muted">
          Compare CMOs, CDMOs and suppliers, and see what is missing before you rely on one.
        </p>
      </div>

      <section className="panel flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <div>
          <h2 className="font-semibold">Supplier Qualification and Control SOP</h2>
          <p className="text-muted">Your company&rsquo;s rules for choosing and watching vendors. Write and approve this first.</p>
        </div>
        {sop ? (
          <Link href={`/documents/${sop.id}`} className="btn btn-secondary btn-sm">
            Open {sop.code}
          </Link>
        ) : (
          canEdit(user.role) && <CreateDocumentButton catalogKey="sop-supplier" productId="" label="Start the SOP" primary />
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex gap-1" aria-label="View">
          {[
            { label: "Tracking list", value: undefined },
            { label: "Compare", value: "compare" },
          ].map((tab) => (
            <Link
              key={tab.label}
              href={link({ view: tab.value, kind })}
              aria-current={(tab.value === "compare") === compare ? "page" : undefined}
              className={cn("btn btn-sm", (tab.value === "compare") === compare ? "btn-primary" : "btn-secondary")}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
        {all.length > 0 && (
          <a href="/api/exports/vendors/csv" className="btn btn-secondary btn-sm">
            Download list (CSV)
          </a>
        )}
      </div>

      {kinds.length > 1 && (
        <nav className="flex flex-wrap items-center gap-x-3 text-sm" aria-label="Kind of vendor">
          {[undefined, ...kinds].map((k) => (
            <Link
              key={k ?? "all"}
              href={link({ view, kind: k, stage })}
              aria-current={k === kind ? "true" : undefined}
              className={cn(k === kind ? "font-semibold" : "link")}
            >
              {k ? VENDOR_KINDS[k] : "All kinds"}
            </Link>
          ))}
        </nav>
      )}

      {!compare && all.length > 0 && (
        <nav className="flex flex-wrap items-center gap-x-3 text-sm" aria-label="Stage">
          {[undefined, ...STAGES].map((s) => {
            const count = all.filter((v) => (!kind || v.evaluation.kind === kind) && (!s || stageOf(v.evaluation.answers) === s)).length;
            if (s && !count) return null;
            return (
              <Link
                key={s ?? "all"}
                href={link({ kind, stage: s })}
                aria-current={s === stage ? "true" : undefined}
                className={cn(s === stage ? "font-semibold" : "link")}
              >
                {s ?? "All stages"} ({count})
              </Link>
            );
          })}
        </nav>
      )}

      {vendors.length === 0 ? (
        <p className="text-sm text-muted">{all.length ? "No vendors match this filter." : "No vendors yet. Add each candidate you are talking to."}</p>
      ) : !compare ? (
        <div className="panel overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Company</th>
                <th>Stage</th>
                <th>Contact</th>
                <th>Last contact</th>
                <th>Follow up</th>
                <th>Vetting</th>
              </tr>
            </thead>
            <tbody>
              {due.map((v) => {
                const { answers } = v.evaluation;
                const late = !!answers.followUp && answers.followUp < today && stageOf(answers) !== "Not proceeding";
                return (
                  <tr key={v.id}>
                    <td>
                      <Link href={`/vendors/${v.id}`} className="link font-medium">
                        {v.name}
                      </Link>
                      <span className="block text-xs text-muted">{VENDOR_KINDS[v.evaluation.kind]}</span>
                    </td>
                    <td>{stageOf(answers)}</td>
                    <td>
                      {answers.contactName && <span className="block">{answers.contactName}</span>}
                      {answers.email && (
                        <a href={`mailto:${answers.email}`} className="link block break-all">
                          {answers.email}
                        </a>
                      )}
                      {answers.phone && <span className="block text-muted">{answers.phone}</span>}
                      {!answers.contactName && !answers.email && !answers.phone && <span className="text-muted">None yet</span>}
                    </td>
                    <td className="whitespace-nowrap">{v.lastContact ?? "Never"}</td>
                    <td>
                      {answers.followUp && (
                        <span className={cn("block whitespace-nowrap", late && "font-medium text-red-700 dark:text-red-400")}>
                          {answers.followUp}
                          {late && " (overdue)"}
                        </span>
                      )}
                      {answers.nextStep && <span className="block text-xs text-muted">{answers.nextStep}</span>}
                    </td>
                    <td>
                      <ul className="text-xs">
                        {checksOf(answers, v.audits.length, today).map((c) => (
                          <li key={c.label} className={cn("relative whitespace-nowrap", !c.ok && "text-muted")}>
                            {c.ok ? "✓" : "✗"} {c.label}
                            <span className="sr-only">{c.ok ? ": yes" : ": no"}</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <section>
            <h2 className="mb-2 font-semibold">Ranked by score</h2>
            <div className="panel overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Vendor</th>
                    <th>Approval</th>
                    <th>Score</th>
                    <th>Certificate expires</th>
                    <th>Still missing</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((v) => {
                    const score = scoreOf(v.evaluation.scores);
                    const open = openItems({ evaluation: v.evaluation, audits: v.audits, today });
                    return (
                      <tr key={v.id}>
                        <td>
                          <Link href={`/vendors/${v.id}`} className="link font-medium">
                            {v.name}
                          </Link>
                          <span className="block text-xs text-muted">{VENDOR_KINDS[v.evaluation.kind]}</span>
                        </td>
                        <td>
                          <StatusBadge status={v.approval} />
                        </td>
                        <td className="tabular-nums">
                          {score.scored ? `${score.total} / 100` : "Not scored"}
                        </td>
                        <td className="whitespace-nowrap">{v.evaluation.answers.isoExpiry ?? "None on file"}</td>
                        <td>
                          {open.length === 0 ? (
                            "Nothing"
                          ) : (
                            <ul className={cn("text-xs", v.approval === "APPROVED" && "font-medium text-red-700 dark:text-red-400")}>
                              {open.map((o) => (
                                <li key={o}>{o}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="mb-2 font-semibold">Side by side</h2>
            <div className="panel overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Criterion (weight)</th>
                    {ranked.map((v) => (
                      <th key={v.id}>{v.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {CRITERIA.map((c) => {
                    const best = Math.max(0, ...ranked.map((v) => v.evaluation.scores[c.key] ?? 0));
                    return (
                      <tr key={c.key}>
                        <th scope="row">
                          {c.label} ({c.weight}%)
                        </th>
                        {ranked.map((v) => {
                          const score = v.evaluation.scores[c.key];
                          return (
                            <td
                              key={v.id}
                              className={cn("tabular-nums", ranked.length > 1 && score === best && "font-semibold")}
                            >
                              {score ? `${score} of 5` : "–"}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  <tr>
                    <th scope="row">Total</th>
                    {ranked.map((v) => {
                      const score = scoreOf(v.evaluation.scores);
                      return (
                        <td key={v.id} className="font-semibold tabular-nums">
                          {score.total}
                          {score.scored < score.of && <span className="font-normal text-muted"> (incomplete)</span>}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {canEdit(user.role) && (
        <section className="panel max-w-md p-4">
          <h2 className="mb-3 font-semibold">Add a vendor</h2>
          <ActionForm action={addVendorAction} submit="Add vendor">
            <label className="text-sm font-medium">
              Company name
              <input name="name" required maxLength={200} className="input mt-1" />
            </label>
            <label className="text-sm font-medium">
              Contact person (optional)
              <input name="contactName" maxLength={200} className="input mt-1" />
            </label>
            <label className="text-sm font-medium">
              Email (optional)
              <input name="email" type="email" maxLength={254} className="input mt-1" />
            </label>
            <label className="text-sm font-medium">
              Kind
              <select name="kind" className="input mt-1" defaultValue="CMO">
                {Object.entries(VENDOR_KINDS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
