import Link from "next/link";
import { formatDateTime } from "@/lib/domain/format";
import { statusLabel } from "@/lib/domain/statusRules";
import { requireRole } from "@/lib/auth/session";
import { db } from "@/lib/server/db";
import { AUDIT_ROLES } from "@/lib/domain/roles";
import { AuditAction } from "@/generated/prisma/enums";
import { getEntityLabel as entityLabel } from "@/lib/domain/itemTypes";

const PAGE_SIZE = 200;

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requireRole(AUDIT_ROLES);
  const params = await searchParams;
  // Anything odd in the address is ignored rather than passed to the database.
  const text = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const action = Object.values(AuditAction).find((a) => a === text("action"));
  const entityType = text("entityType");
  const actor = text("actor");
  const page = Math.min(Math.max(Math.trunc(Number(text("page"))) || 1, 1), 100_000);

  const found = await db.auditLog.findMany({
    where: {
      ...(action ? { action } : {}),
      ...(entityType ? { entityType } : {}),
      ...(actor ? { actorUsernameSnapshot: { contains: actor, mode: "insensitive" } } : {}),
    },
    orderBy: [{ timestamp: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE + 1,
  });
  const entries = found.slice(0, PAGE_SIZE);
  const pageHref = (n: number) =>
    `/audit-log?${new URLSearchParams({ ...(action ? { action } : {}), ...(entityType ? { entityType } : {}), ...(actor ? { actor } : {}), page: String(n) })}`;

  const distinctEntityTypes = await db.auditLog.findMany({
    distinct: ["entityType"],
    select: { entityType: true },
    orderBy: { entityType: "asc" },
  });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Audit Log</h1>
        <p className="mt-1 text-sm text-muted">
          Append-only record of every create, edit, status change, link, and auth event.
          Newest first, {PAGE_SIZE} to a page.
        </p>
      </div>

      <form className="flex flex-wrap items-end gap-3 border-b border-neutral-200 pb-4 dark:border-neutral-800">
        <div>
          <label htmlFor="filter-action" className="text-sm font-medium">Action</label>
          <select
            id="filter-action"
            name="action"
            defaultValue={action ?? ""}
            className="input mt-1"
          >
            <option value="">All actions</option>
            {Object.values(AuditAction).map((a) => (
              <option key={a} value={a}>
                {statusLabel(a)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="filter-entity" className="text-sm font-medium">Entity type</label>
          <select
            id="filter-entity"
            name="entityType"
            defaultValue={entityType ?? ""}
            className="input mt-1"
          >
            <option value="">All entity types</option>
            {distinctEntityTypes.map((e) => (
              <option key={e.entityType} value={e.entityType}>
                {entityLabel(e.entityType)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="filter-actor" className="text-sm font-medium">Actor username contains</label>
          <input
            id="filter-actor"
            type="text"
            name="actor"
            defaultValue={actor ?? ""}
            className="input mt-1"
          />
        </div>
        <button
          type="submit"
          className="btn btn-secondary"
        >
          Filter
        </button>
      </form>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-neutral-200 bg-neutral-50 text-xs uppercase text-muted dark:border-neutral-800 dark:bg-neutral-900">
            <tr>
              <th className="px-3 py-2">Timestamp</th>
              <th className="px-3 py-2">Action</th>
              <th className="px-3 py-2">Entity</th>
              <th className="px-3 py-2">Actor</th>
              <th className="px-3 py-2">Reason</th>
              <th className="px-3 py-2">Details</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr
                key={entry.id.toString()}
                className="border-b border-neutral-100 align-top last:border-0 dark:border-neutral-900"
              >
                <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">
                  {formatDateTime(entry.timestamp)}
                </td>
                <td className="px-3 py-2 text-xs font-medium">{statusLabel(entry.action)}</td>
                <td className="px-3 py-2 text-xs">
                  {entityLabel(entry.entityType)}
                  <br />
                  <span className="font-mono text-muted">{entry.entityId}</span>
                </td>
                <td className="px-3 py-2 text-xs">{entry.actorUsernameSnapshot}</td>
                <td className="px-3 py-2 text-xs text-muted">{entry.reasonForChange ?? "—"}</td>
                <td className="px-3 py-2 text-xs">
                  {(entry.beforeState || entry.afterState) && (
                    <details>
                      <summary className="cursor-pointer text-muted">View</summary>
                      {entry.beforeState !== null && (
                        <pre className="mt-1 max-w-xs overflow-x-auto rounded bg-neutral-50 p-2 text-[10px] dark:bg-neutral-900">
                          before: {JSON.stringify(entry.beforeState)}
                        </pre>
                      )}
                      {entry.afterState !== null && (
                        <pre className="mt-1 max-w-xs overflow-x-auto rounded bg-neutral-50 p-2 text-[10px] dark:bg-neutral-900">
                          after: {JSON.stringify(entry.afterState)}
                        </pre>
                      )}
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {entries.length === 0 && (
          <p className="p-6 text-center text-sm text-muted">No matching audit entries.</p>
        )}
      </div>
      {(page > 1 || found.length > PAGE_SIZE) && (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          {page > 1 && (
            <Link href={pageHref(page - 1)} className="btn btn-secondary">
              Newer
            </Link>
          )}
          <span className="text-muted">Page {page}</span>
          {found.length > PAGE_SIZE && (
            <Link href={pageHref(page + 1)} className="btn btn-secondary">
              Older
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
