import { formatDateTime } from "@/lib/domain/format";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getItemTypeConfigBySlug } from "@/lib/domain/itemTypes";
import { listVersionHistory } from "@/lib/server/repository/items";
import { requireUser } from "@/lib/auth/session";
import { formatFieldValue } from "@/lib/domain/formatField";

export default async function ItemHistoryPage({
  params,
}: {
  params: Promise<{ type: string; id: string }>;
}) {
  await requireUser();
  const { type: slug, id } = await params;
  const config = getItemTypeConfigBySlug(slug);
  if (!config) notFound();

  const versions = await listVersionHistory(config.type, id);
  if (versions.length === 0) notFound();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link
        href={`/items/${slug}/${id}`}
        className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to the record
      </Link>
      <h1 className="text-2xl font-semibold">Version history — {config.label}</h1>

      {versions.map((version) => (
        <div
          key={version.id}
          className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
        >
          <p className="text-sm font-medium">
            Version {version.versionNumber} — {(version.createdBy as { fullName: string }).fullName}
            {" · "}
            {formatDateTime(version.createdAt)}
          </p>
          <dl className="mt-3 flex flex-col gap-2">
            {config.fields.map((field) => (
              <div key={field.key}>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {field.label}
                </dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm">
                  {formatFieldValue(field, version[field.key])}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
