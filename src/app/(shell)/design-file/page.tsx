import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProduct } from "@/lib/auth/currentProduct";
import { getDesignFile, progressOf } from "@/lib/server/documents/repository";
import { ELEMENTS, CUSTOM_KEY, TRAIT_LABELS, revisionLabel, traitsOf } from "@/lib/ddf/catalog";
import { canEdit, canManageQuality } from "@/lib/domain/roles";
import { StatusBadge } from "@/components/status-badge";
import { ActionForm } from "@/components/action-form";
import { CreateDocumentButton } from "@/components/documents/create-document-button";
import { createDocumentAction, setApplicabilityAction } from "@/app/(shell)/documents/actions";
import { formatDate } from "@/lib/domain/format";
import { cn } from "@/lib/utils";

const FILTERS = [
  ["all", "All"],
  ["todo", "Not started"],
  ["open", "In progress"],
  ["approved", "Approved"],
  ["na", "Not applicable"],
] as const;
type Filter = (typeof FILTERS)[number][0];

export default async function DesignFilePage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  const current = await getCurrentProduct();
  const { show } = await searchParams;
  const filter: Filter = FILTERS.some(([f]) => f === show) ? (show as Filter) : "all";

  if (!current) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <h1 className="page-title">Set up your first product</h1>
        <p className="mt-2 text-sm text-muted">
          The Design Development File lists every document a product needs, based on what kind of device it is.
        </p>
        {canManageQuality(user.role) ? (
          <Link href="/admin/products" className="btn btn-primary mt-4">
            Add a product
          </Link>
        ) : (
          <p className="mt-4 text-sm">Ask an administrator or Quality to add one.</p>
        )}
      </div>
    );
  }

  const { product, rows, custom } = await getDesignFile(current.id);
  const progress = progressOf(rows);
  const writer = canEdit(user.role);
  const manager = canManageQuality(user.role);

  const stateOf = (row: (typeof rows)[number]): Filter => {
    if (!row.applicable) return "na";
    const live = row.documents.filter((d) => d.status !== "OBSOLETE");
    if (live.length === 0) return "todo";
    return live.every((d) => d.status === "APPROVED") ? "approved" : "open";
  };
  const visible = rows.filter((row) =>
    filter === "all" ? row.applicable : stateOf(row) === filter
  );
  const clauses = ELEMENTS.filter((e) => visible.some((r) => r.entry.clause === e.clause));

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="page-title">Design Development File: {product.name}</h1>
            <p className="mt-1 text-sm text-muted">
              {[product.deviceClass, ...traitsOf(product).map((t) => TRAIT_LABELS[t])].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Link href="/design-file/index" className="btn btn-secondary">
            Printable file index
          </Link>
        </div>
        <div>
          <div
            className="flex h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
            role="img"
            aria-label={`${progress.approved} approved, ${progress.started} in progress, ${progress.missing} not started`}
          >
            <span className="bg-accent-600" style={{ width: `${(progress.approved / Math.max(progress.required, 1)) * 100}%` }} />
            <span className="bg-accent-300" style={{ width: `${(progress.started / Math.max(progress.required, 1)) * 100}%` }} />
          </div>
          <p className="mt-1 text-sm">
            <strong>{progress.approved}</strong> of {progress.required} applicable documents approved,{" "}
            {progress.started} in progress, {progress.missing} not started
          </p>
        </div>
        <nav className="flex flex-wrap gap-1" aria-label="Filter documents">
          {FILTERS.map(([key, label]) => (
            <Link
              key={key}
              href={key === "all" ? "/design-file" : `/design-file?show=${key}`}
              aria-current={filter === key ? "true" : undefined}
              className={cn("btn btn-sm", filter === key ? "btn-primary" : "btn-secondary")}
            >
              {label}
            </Link>
          ))}
        </nav>
        {clauses.length > 1 && (
          <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Jump to clause">
            {clauses.map((e) => (
              <a key={e.clause} href={`#c${e.clause}`} className="link">
                {e.clause} {e.title.replace("Design and Development ", "").replace("Design ", "")}
              </a>
            ))}
          </nav>
        )}
      </header>

      {visible.length === 0 && <p className="panel p-4 text-sm text-muted">Nothing matches this filter.</p>}

      {clauses.map((element) => (
        <section key={element.clause} id={`c${element.clause}`} className="scroll-mt-4">
          <h2 className="font-semibold">
            §{element.clause} {element.title}
          </h2>
          <p className="mb-2 max-w-[75ch] text-sm text-muted">{element.requirement}</p>
          <ul className="panel divide-y divide-line">
            {visible
              .filter((r) => r.entry.clause === element.clause)
              .map(({ entry, documents, applicable, override }) => (
                <li key={entry.key} className="grid grid-cols-1 gap-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                  <div>
                    <p className="text-sm font-medium">
                      {entry.title}
                      {entry.scope === "company" && <span className="ml-1 text-xs text-muted">(company-wide)</span>}
                    </p>
                    <p className="text-xs text-muted">
                      Submitted to FDA: {entry.fda}. EU notified body: {entry.eu}.
                    </p>
                    {override && (
                      <p className="mt-1 text-xs">
                        Marked {override.applicable ? "applicable" : "not applicable"} by {override.setBy.fullName},{" "}
                        {formatDate(override.setAt)}: {override.justification}
                      </p>
                    )}
                    {manager && (
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-muted">
                          {applicable ? "Mark not applicable" : "Mark applicable"}
                        </summary>
                        <ActionForm
                          action={setApplicabilityAction}
                          submit="Record decision"
                          submitClass="btn-secondary btn-sm"
                          className="mt-1 gap-1"
                        >
                          <input type="hidden" name="productId" value={product.id} />
                          <input type="hidden" name="catalogKey" value={entry.key} />
                          <input type="hidden" name="applicable" value={String(!applicable)} />
                          <input name="justification" required aria-label="Justification" placeholder="Justification" className="input" />
                        </ActionForm>
                      </details>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col items-start gap-1">
                    {documents.map((d) => (
                      <Link
                        key={d.id}
                        href={`/documents/${d.id}`}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        <span className="shrink-0 font-mono text-xs text-muted">{d.code}</span>
                        <span className="truncate">{d.title}</span>
                        <span className="ml-auto shrink-0 text-xs text-muted">Rev. {revisionLabel(d.revisionNumber)}</span>
                        <StatusBadge status={d.status} />
                      </Link>
                    ))}
                    {!applicable ? (
                      <p className="px-2 text-sm text-muted">Not applicable to this product</p>
                    ) : (
                      writer && (
                        <CreateDocumentButton
                          catalogKey={entry.key}
                          productId={product.id}
                          primary={documents.length === 0}
                          label={documents.length === 0 ? "Start document" : "Add another"}
                        />
                      )
                    )}
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ))}

      {filter === "all" && (
        <section>
          <h2 className="font-semibold">Other documents</h2>
          <p className="mb-2 text-sm text-muted">Anything the roadmap doesn’t list.</p>
          <div className="panel flex flex-col gap-3 p-4">
            {custom.map((d) => (
              <Link key={d.id} href={`/documents/${d.id}`} className="flex items-center gap-2 text-sm">
                <span className="font-mono text-xs text-muted">{d.code}</span>
                <span className="min-w-0 truncate">{d.title}</span>
                <StatusBadge status={d.status} className="ml-auto" />
              </Link>
            ))}
            {writer && (
              <ActionForm action={createDocumentAction} submit="Create blank document" submitClass="btn-secondary">
                <input type="hidden" name="catalogKey" value={CUSTOM_KEY} />
                <input type="hidden" name="productId" value={product.id} />
                <input name="title" required aria-label="Title" placeholder="Document title" className="input max-w-sm" />
              </ActionForm>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
