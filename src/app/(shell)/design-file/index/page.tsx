import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProduct } from "@/lib/auth/currentProduct";
import { getDesignFile, listDocuments } from "@/lib/server/documents/repository";
import { ELEMENTS, revisionLabel } from "@/lib/ddf/catalog";
import { formatDate, formatDateTime } from "@/lib/domain/format";
import { PrintButton } from "@/components/documents/print-button";

/** The §7.3.10 record: what's in the file, and at which approved revision. */
export default async function DesignFileIndexPage() {
  const user = await requireUser();
  const current = await getCurrentProduct();
  if (!current) redirect("/design-file");
  const [{ product, rows }, documents] = await Promise.all([getDesignFile(current.id), listDocuments()]);
  const approvedById = new Map(documents.map((d) => [d.id, d.rounds[0]]));

  return (
    <div className="mx-auto max-w-4xl">
      <div className="no-print mb-4 flex items-center justify-between">
        <Link href="/design-file" className="link text-sm">
          Back to Design Development File
        </Link>
        <PrintButton />
      </div>
      <h1 className="page-title">Design Development File index: {product.name}</h1>
      <p className="mt-1 mb-4 text-sm text-muted">
        Generated {formatDateTime(new Date())} by {user.fullName}
      </p>
      <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th>Record</th>
            <th>Document</th>
            <th>Approved revision</th>
            <th>FDA</th>
            <th>EU</th>
          </tr>
        </thead>
        {ELEMENTS.map((element) => (
          <tbody key={element.clause}>
            <tr>
              <th colSpan={5} scope="rowgroup" className="pt-4 !text-foreground">
                §{element.clause} {element.title}
              </th>
            </tr>
            {rows
              .filter((r) => r.entry.clause === element.clause)
              .flatMap(({ entry, documents: docs, applicable, override }) => {
                const live = docs.filter((d) => d.status !== "OBSOLETE");
                return (live.length ? live : [null]).map((d) => {
                  const approved = d ? approvedById.get(d.id) : undefined;
                  return (
                    <tr key={d?.id ?? entry.key}>
                      <td>{entry.title}</td>
                      <td>
                        {d ? (
                          <span className="font-mono text-xs">{d.code}</span>
                        ) : applicable ? (
                          "Missing"
                        ) : (
                          `Not applicable: ${override?.justification ?? "device has no such characteristic"}`
                        )}
                      </td>
                      <td>
                        {approved
                          ? `Rev. ${revisionLabel(approved.revisionNumber)}, ${formatDate(approved.closedAt!)}`
                          : d
                            ? "Not yet approved"
                            : ""}
                      </td>
                      <td>{entry.fda}</td>
                      <td>{entry.eu}</td>
                    </tr>
                  );
                });
              })}
          </tbody>
        ))}
      </table>
      </div>
    </div>
  );
}
