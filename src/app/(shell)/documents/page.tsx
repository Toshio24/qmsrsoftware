import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { listDocuments } from "@/lib/server/documents/repository";
import { revisionLabel } from "@/lib/ddf/catalog";
import { StatusBadge } from "@/components/status-badge";
import { formatDate } from "@/lib/domain/format";
import { cn } from "@/lib/utils";

const STATUSES = [
  ["", "All"],
  ["DRAFT", "Draft"],
  ["IN_REVIEW", "In review"],
  ["PENDING_APPROVAL", "Awaiting approval"],
  ["APPROVED", "Approved"],
  ["OBSOLETE", "Obsolete"],
] as const;

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireUser();
  const { status = "" } = await searchParams;
  const all = await listDocuments();
  const documents = status ? all.filter((d) => d.status === status) : all;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="page-title">All documents</h1>
      <nav className="flex flex-wrap gap-1" aria-label="Filter by status">
        {STATUSES.map(([key, label]) => (
          <Link
            key={key}
            href={key ? `/documents?status=${key}` : "/documents"}
            className={cn("btn btn-sm", status === key ? "btn-primary" : "btn-secondary")}
          >
            {label}
          </Link>
        ))}
      </nav>
      {documents.length === 0 ? (
        <p className="panel p-4 text-sm text-muted">
          No documents here. Start one from the <Link href="/design-file" className="link">Design Development File</Link>.
        </p>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Number</th>
                <th>Title</th>
                <th>Product</th>
                <th>Revision</th>
                <th>Status</th>
                <th>Last approved</th>
                <th>Last change</th>
              </tr>
            </thead>
            <tbody>
              {documents.map((d) => (
                <tr key={d.id}>
                  <td className="font-mono text-xs">{d.code}</td>
                  <td>
                    <Link href={`/documents/${d.id}`} className="link font-medium wrap-anywhere">
                      {d.title}
                    </Link>
                  </td>
                  <td>{d.product?.name ?? "Company"}</td>
                  <td>Rev. {revisionLabel(d.revisionNumber)}</td>
                  <td>
                    <StatusBadge status={d.status} />
                  </td>
                  <td>
                    {d.rounds[0]?.closedAt
                      ? `Rev. ${revisionLabel(d.rounds[0].revisionNumber)}, ${formatDate(d.rounds[0].closedAt)}`
                      : "Never"}
                  </td>
                  <td>{formatDate(d.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
