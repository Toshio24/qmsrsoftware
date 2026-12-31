import { stringify } from "csv-stringify/sync";
import { requireUser } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { listVendors } from "@/lib/server/vendors";
import { VENDOR_KINDS, checksOf, scoreOf, stageOf } from "@/lib/domain/vendors";
import { AuditAction } from "@/generated/prisma/enums";

export async function GET() {
  const user = await requireUser();
  const today = new Date().toISOString().slice(0, 10);
  const rows = (await listVendors()).map((v) => {
    const { answers, scores, kind } = v.evaluation;
    return {
      Company: v.name,
      Kind: VENDOR_KINDS[kind],
      Stage: stageOf(answers),
      Approval: v.approval,
      Contact: answers.contactName ?? "",
      Email: answers.email ?? "",
      Phone: answers.phone ?? "",
      "Last contact": v.lastContact ?? "",
      "Follow up on": answers.followUp ?? "",
      "Next step": answers.nextStep ?? "",
      "Score (of 100)": scoreOf(scores).scored ? scoreOf(scores).total : "",
      ...Object.fromEntries(checksOf(answers, v.audits.length, today).map((c) => [c.label, c.ok ? "Yes" : "No"])),
    };
  });

  await writeAuditLog(db, { entityType: "Export", entityId: "vendors-csv", action: AuditAction.EXPORT, actor: user });

  return new Response(stringify(rows, { header: true, escape_formulas: true, bom: true }), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="qms-vendor-list-${today}.csv"`,
    },
  });
}
