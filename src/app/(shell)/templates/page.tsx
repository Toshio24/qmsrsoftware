import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { UserRole } from "@/generated/prisma/enums";
import { db } from "@/lib/server/db";
import { CATALOG, ELEMENTS, SUPPLIER_CATALOG, SUPPLIER_ELEMENT } from "@/lib/ddf/catalog";
import { formatDate } from "@/lib/domain/format";

export default async function TemplatesPage() {
  await requireRole([UserRole.ADMIN, UserRole.QA]);
  const versions = await db.templateVersion.findMany({
    orderBy: { createdAt: "desc" },
    include: { createdBy: true },
  });
  const latest = new Map<string, (typeof versions)[number]>();
  for (const v of versions) if (!latest.has(v.catalogKey)) latest.set(v.catalogKey, v);

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="page-title">Templates</h1>
      <p className="mt-1 mb-4 text-sm text-muted">
        The starting text for new documents. Editing a template never changes documents that already exist.
      </p>
      {[...ELEMENTS, SUPPLIER_ELEMENT].map((element) => (
        <section key={element.clause} className="mb-4">
          <h2 className="mb-1 font-semibold">
            §{element.clause} {element.title}
          </h2>
          <ul className="panel divide-y divide-line">
            {[...CATALOG, ...SUPPLIER_CATALOG].filter((e) => e.clause === element.clause).map((entry) => {
              const edit = latest.get(entry.key);
              return (
                <li key={entry.key}>
                  <Link href={`/templates/${entry.key}`} className="flex justify-between gap-3 px-4 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
                    <span>{entry.title}</span>
                    <span className="shrink-0 text-xs text-muted">
                      {edit ? `Edited by ${edit.createdBy.fullName}, ${formatDate(edit.createdAt)}` : "Standard"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
