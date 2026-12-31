import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { getItemTypeConfigBySlug } from "@/lib/domain/itemTypes";
import { getDistinctFieldValues, getItemWithCurrentVersion } from "@/lib/server/repository/items";
import { requireWriter } from "@/lib/auth/session";
import { ItemForm } from "../../item-form";
import { createItemVersionAction } from "./actions";

export default async function EditItemPage({
  params,
}: {
  params: Promise<{ type: string; id: string }>;
}) {
  await requireWriter();
  const { type: slug, id } = await params;
  const config = getItemTypeConfigBySlug(slug);
  if (!config) notFound();

  const result = await getItemWithCurrentVersion(config.type, id);
  if (!result || !result.version) notFound();
  const { item, version } = result;
  if (item.status === "RETIRED") redirect(`/items/${slug}/${id}`);

  const backHref = `/items/${slug}/${item.id}`;

  const suggestFields = config.fields.filter((f) => f.suggestFromExisting);
  const fieldSuggestions = Object.fromEntries(
    await Promise.all(
      suggestFields.map(async (f) => [f.key, await getDistinctFieldValues(config.type, f.key)] as const)
    )
  );

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={backHref}
        className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-neutral-700 hover:underline dark:hover:text-neutral-300"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to {item.humanCode}
      </Link>
      <div>
        <p className="font-mono text-xs text-muted">{item.humanCode}</p>
        <h1 className="text-2xl font-semibold">
          Edit {config.label} — creates version {item.currentVersionNo + 1}
        </h1>
        <p className="mt-1 text-sm text-muted">
          The current version is kept as history; this saves a new one.
          {["APPROVED", "EFFECTIVE", "REJECTED"].includes(item.status) &&
            " Saving returns the record to Draft, so it must be signed again."}
        </p>
      </div>
      <ItemForm
        fields={config.fields}
        action={createItemVersionAction.bind(null, slug, item.id)}
        defaultValues={version}
        submitLabel="Save new version"
        cancelHref={backHref}
        baseVersion={item.currentVersionNo}
        fieldSuggestions={fieldSuggestions}
      />
    </div>
  );
}
