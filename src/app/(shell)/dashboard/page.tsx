import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProduct } from "@/lib/auth/currentProduct";
import { db } from "@/lib/server/db";
import { getDesignFile, getMyWork, progressOf } from "@/lib/server/documents/repository";
import { AUDIT_ROLES, canManageQuality } from "@/lib/domain/roles";
import { StatusBadge } from "@/components/status-badge";
import { formatDate, formatDateTime } from "@/lib/domain/format";
import { getEntityLabel } from "@/lib/domain/itemTypes";

function Row({ href, code, title, note }: { href: string; code: string; title: string; note: string }) {
  return (
    <li>
      <Link href={href} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
        <span className="font-mono text-xs text-muted">{code}</span>
        <span className="font-medium">{title}</span>
        <span className="ml-auto text-xs text-muted">{note}</span>
      </Link>
    </li>
  );
}

export default async function HomePage() {
  const user = await requireUser();
  const product = await getCurrentProduct();
  const [work, file, activity] = await Promise.all([
    getMyWork(user.id),
    product ? getDesignFile(product.id) : null,
    // Account events belong to the audit log, which not everyone may read.
    AUDIT_ROLES.includes(user.role)
      ? db.auditLog.findMany({
          where: { action: { notIn: ["LOGIN", "LOGOUT", "LOGIN_FAILED"] } },
          orderBy: { timestamp: "desc" },
          take: 8,
        })
      : [],
  ]);
  const waiting = work.approvals.length + work.reviews.length + work.returned.length;
  const progress = file ? progressOf(file.rows) : null;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8">
      <h1 className="page-title">
        {waiting === 0
          ? `Nothing is waiting on you, ${user.fullName.split(" ")[0]}`
          : `${waiting} ${waiting === 1 ? "document needs" : "documents need"} you, ${user.fullName.split(" ")[0]}`}
      </h1>

      {!product && canManageQuality(user.role) && (
        <div className="panel p-4">
          <h2 className="font-semibold">Start here</h2>
          <ol className="mt-2 list-decimal pl-5 text-sm">
            <li>Add your team under Administration, Users. Approval needs at least two people besides the author.</li>
            <li>Add your first product and say what kind of device it is.</li>
            <li>Open the Design Development File and start with the Design and Development Plan.</li>
          </ol>
          <Link href="/admin/products" className="btn btn-primary mt-3">
            Add a product
          </Link>
        </div>
      )}

      {waiting > 0 && (
        <ul className="panel divide-y divide-line">
          {work.approvals.map((r) => (
            <Row
              key={r.id}
              href={`/documents/${r.documentId}`}
              code={r.document.code}
              title={r.title}
              note={`Your final approval · from ${r.submittedBy.fullName}, ${formatDate(r.submittedAt)}`}
            />
          ))}
          {work.reviews.map((a) => (
            <Row
              key={a.id}
              href={`/documents/${a.round.documentId}`}
              code={a.round.document.code}
              title={a.round.title}
              note={`Your ${a.function} review · from ${a.round.submittedBy.fullName}, ${formatDate(a.round.submittedAt)}`}
            />
          ))}
          {work.returned.map((d) => (
            <Row key={d.id} href={`/documents/${d.id}`} code={d.code} title={d.title} note="Sent back to you" />
          ))}
        </ul>
      )}

      {product && progress && (
        <section>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="font-semibold">{product.name} Design Development File</h2>
            <Link href="/design-file" className="link text-sm">
              Open
            </Link>
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
            <span className="bg-accent-600" style={{ width: `${(progress.approved / Math.max(progress.required, 1)) * 100}%` }} />
            <span className="bg-accent-300" style={{ width: `${(progress.started / Math.max(progress.required, 1)) * 100}%` }} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {progress.approved} approved, {progress.started} in progress, {progress.missing} not started
          </p>
        </section>
      )}

      {work.drafts.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Continue writing</h2>
          <ul className="panel divide-y divide-line">
            {work.drafts.map((d) => (
              <li key={d.id}>
                <Link href={`/documents/${d.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
                  <span className="font-mono text-xs text-muted">{d.code}</span>
                  <span className="truncate font-medium">{d.title}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted">{d.product?.name ?? "Company"}</span>
                  <StatusBadge status={d.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {activity.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Recent activity</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {activity.map((a) => (
              <li key={a.id.toString()}>
                <span className="text-muted">{formatDateTime(a.timestamp)}</span>{" "}
                <span className="font-medium">{a.actorUsernameSnapshot}</span>{" "}
                {a.action.toLowerCase().replaceAll("_", " ")} · {getEntityLabel(a.entityType)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
