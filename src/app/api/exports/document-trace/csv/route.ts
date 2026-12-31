import { stringify } from "csv-stringify/sync";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProduct } from "@/lib/auth/currentProduct";
import { getDocumentTrace } from "@/lib/server/documents/links";
import { writeAuditLog } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { AuditAction } from "@/generated/prisma/enums";
import { exportFilenamePart } from "@/lib/domain/product";
import { revisionLabel } from "@/lib/ddf/catalog";

export async function GET() {
  const user = await requireUser();
  const product = await getCurrentProduct();
  const { documents, links } = await getDocumentTrace(product?.id ?? null);
  const byId = new Map(documents.map((d) => [d.id, d]));
  const codes = (ids: string[]) =>
    ids
      .map((id) => byId.get(id)!.code)
      .sort()
      .join("; ");

  const csv = stringify(
    documents.map((d) => ({
      "Document number": d.code,
      Title: d.title,
      Revision: `Rev. ${revisionLabel(d.revisionNumber)}`,
      Status: d.status,
      "Traces to": codes(links.filter((l) => l.sourceId === d.id).map((l) => l.targetId)),
      "Traced from": codes(links.filter((l) => l.targetId === d.id).map((l) => l.sourceId)),
    })),
    { header: true, escape_formulas: true, bom: true }
  );

  await writeAuditLog(db, { entityType: "Export", entityId: "document-trace-csv", action: AuditAction.EXPORT, actor: user });

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="qms-document-trace${exportFilenamePart(product)}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
