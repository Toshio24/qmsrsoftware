import Link from "next/link";
import { listDocuments } from "@/lib/server/documents/repository";
import { ActionForm } from "@/components/action-form";
import { StatusBadge } from "@/components/status-badge";
import { createDocumentAction } from "@/app/(shell)/documents/actions";
import { CUSTOM_KEY } from "@/lib/ddf/catalog";

/** Written reports attached to a record, e.g. a CAPA investigation. */
export async function RecordDocuments({
  traceItemId,
  productId,
  canWrite,
}: {
  traceItemId: string;
  productId: string | null;
  canWrite: boolean;
}) {
  const documents = await listDocuments({ traceItemId });
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">Documents</h2>
      {documents.map((d) => (
        <Link key={d.id} href={`/documents/${d.id}`} className="panel flex items-center gap-2 px-3 py-2 text-sm">
          <span className="font-mono text-xs text-muted">{d.code}</span>
          <span>{d.title}</span>
          <StatusBadge status={d.status} className="ml-auto" />
        </Link>
      ))}
      {canWrite ? (
        <ActionForm action={createDocumentAction} submit="Create document" submitClass="btn-secondary">
          <input type="hidden" name="catalogKey" value={CUSTOM_KEY} />
          <input type="hidden" name="traceItemId" value={traceItemId} />
          <input type="hidden" name="productId" value={productId ?? ""} />
          <input name="title" required aria-label="Title" placeholder="For example: investigation report" className="input max-w-sm" />
        </ActionForm>
      ) : (
        documents.length === 0 && <p className="text-sm text-muted">No documents.</p>
      )}
    </section>
  );
}
