import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { JSONContent } from "@tiptap/core";
import { requireUser } from "@/lib/auth/session";
import { getDocument, getSignatures } from "@/lib/server/documents/repository";
import { loadYDoc } from "@/lib/collab/store";
import { stripGuidance, ydocToJSON } from "@/lib/editor/content";
import { writeAuditLog } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { AuditAction } from "@/generated/prisma/enums";
import { revisionLabel } from "@/lib/ddf/catalog";
import { formatDateTime } from "@/lib/domain/format";
import { ReadOnlyContent } from "@/components/documents/read-only-content";
import { SignatureList } from "@/components/documents/signature-list";
import { PrintButton } from "@/components/documents/print-button";

export default async function PrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ round?: string; at?: string }>;
}) {
  const user = await requireUser();
  if (user.forcePasswordReset) redirect("/change-password");
  const { id } = await params;
  const { round: roundId, at } = await searchParams;
  const doc = await getDocument(id);
  if (!doc) notFound();

  const historical = at && /^\d{1,18}$/.test(at) ? BigInt(at) : undefined;
  // Default: the copy under review, else the approved copy, else the draft.
  const round = roundId
    ? doc.rounds.find((r) => r.id === roundId)
    : historical !== undefined || doc.status === "DRAFT"
      ? undefined
      : (doc.rounds.find((r) => r.outcome === "PENDING") ?? doc.rounds.find((r) => r.outcome === "APPROVED"));
  if (roundId && !round) notFound();

  const content = round
    ? (round.content as JSONContent)
    : stripGuidance(ydocToJSON(await loadYDoc(id, undefined, historical)));
  const signatures = round ? await getSignatures([round.id]) : [];

  const stamp = !round
    ? "UNCONTROLLED COPY: not approved"
    : round.outcome !== "APPROVED"
      ? "UNCONTROLLED COPY: not approved"
      : doc.status === "OBSOLETE"
        ? "OBSOLETE: do not use"
        : doc.rounds.find((r) => r.outcome === "APPROVED")?.id !== round.id
          ? "SUPERSEDED REVISION"
          : null;

  await writeAuditLog(db, {
    entityType: "Document",
    entityId: id,
    action: AuditAction.EXPORT,
    actor: user,
    afterState: { view: "print", roundId: round?.id ?? null, at: at ?? null },
  });

  return (
    <div className="mx-auto w-full max-w-[52rem] p-6 print:max-w-none print:p-0">
      <div className="no-print mb-6 flex items-center justify-between">
        <Link href={`/documents/${id}`} className="link text-sm">
          Back to document
        </Link>
        <PrintButton />
      </div>

      <header className="mb-8 border-b-2 border-foreground pb-3">
        {stamp && <p className="mb-2 border border-red-700 px-2 py-1 text-center font-bold text-red-700">{stamp}</p>}
        <h1 className="text-2xl font-semibold text-balance">{round?.title ?? doc.title}</h1>
        <p className="mt-1 text-sm">
          {doc.code} · Rev. {revisionLabel(round?.revisionNumber ?? doc.revisionNumber)} ·{" "}
          {doc.product?.name ?? "Company-wide"}
          {round?.outcome === "APPROVED" && round.closedAt && ` · Effective ${formatDateTime(round.closedAt)}`}
        </p>
      </header>

      <ReadOnlyContent content={content} />

      {round && (
        <section className="mt-10">
          <h2 className="mb-2 font-semibold">Electronic signatures</h2>
          <SignatureList signatures={signatures} />
          <p className="mt-2 text-xs break-all text-muted">Content SHA-256: {round.contentHash}</p>
        </section>
      )}
      <p className="mt-6 text-xs text-muted">
        Printed by {user.fullName} on {formatDateTime(new Date())}. Printed copies are uncontrolled; check the system
        for the current revision.
      </p>
    </div>
  );
}
