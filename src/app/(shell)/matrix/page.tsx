import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProduct } from "@/lib/auth/currentProduct";
import { getMatrixItems, getMatrixLinks, computeConnectedIds } from "@/lib/server/repository/matrix";
import { itemTypeRegistry, itemTypeBySlug } from "@/lib/domain/itemTypes";
import { ItemType } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";
import { TableView } from "./table-view";
import { DocumentView } from "./document-view";
import { getDocumentTrace } from "@/lib/server/documents/links";
import { canEdit } from "@/lib/domain/roles";
import { TraceMap } from "@/components/trace/trace-map";
import { getTraceMap } from "@/lib/server/repository/traceMap";

const VIEW_MODES = ["map", "table", "documents"] as const;
const VIEW_LABELS = { map: "Map", table: "Records table", documents: "Documents" };
type ViewMode = (typeof VIEW_MODES)[number];

export default async function MatrixPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; type?: string; focus?: string }>;
}) {
  const user = await requireUser();
  const { view: viewParam, type: typeSlug, focus } = await searchParams;
  // A focus or type filter only applies to records, so it implies the records view.
  const view: ViewMode = VIEW_MODES.includes(viewParam as ViewMode)
    ? (viewParam as ViewMode)
    : focus || typeSlug
      ? "table"
      : "map";

  const typeConfig = typeSlug ? itemTypeBySlug.get(typeSlug) : undefined;
  const typeFilter: ItemType | undefined = typeConfig?.type;
  const product = await getCurrentProduct();

  // Always load the full unfiltered graph (beyond the product scope) — the
  // type filter and focus mode are both applied in JS below, since a focus
  // chain can span item types outside whatever type filter happens to be
  // selected. The product scope itself (current product's scoped records +
  // every shared Quality Operations record) is applied in the query.
  const [allItems, allLinks] = await Promise.all([getMatrixItems(undefined, product?.id), getMatrixLinks()]);

  let items = typeFilter ? allItems.filter((i) => i.itemType === typeFilter) : allItems;
  let links = allLinks;

  if (focus) {
    const connected = computeConnectedIds(focus, allLinks);
    items = allItems.filter((i) => connected.has(i.id));
    links = allLinks.filter((l) => connected.has(l.sourceItemId) && connected.has(l.targetItemId));
  }

  const trace = view === "documents" ? await getDocumentTrace(product?.id ?? null) : null;

  const map = view === "map" ? await getTraceMap(product?.id ?? null) : null;

  const baseParams = new URLSearchParams();
  if (typeSlug) baseParams.set("type", typeSlug);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">Traceability</h1>
            {product && (
              <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-medium text-white dark:bg-neutral-100 dark:text-neutral-900">
                {product.name}
              </span>
            )}
          </div>
          <p className="text-sm text-muted">
            {map
              ? "How every need, input, output, test and risk connects, and which documents they come from."
              : trace
              ? "Map which document traces to which. Tick to link; every change is logged."
              : focus
              ? `Showing the full upstream/downstream chain for the focused item (${items.length} item${items.length === 1 ? "" : "s"}).`
              : `${items.length} item${items.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {focus && (
            <Link
              href={`/matrix?view=${view}${typeSlug ? `&type=${typeSlug}` : ""}`}
              className="text-sm text-muted underline-offset-2 hover:underline"
            >
              Clear focus
            </Link>
          )}
          <Link href="/matrix/gaps" className="text-sm underline-offset-2 hover:underline">
            Coverage gaps →
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-3 dark:border-neutral-800">
        <div className="flex gap-1">
          {VIEW_MODES.map((mode) => {
            const params = new URLSearchParams(baseParams);
            params.set("view", mode);
            if (focus) params.set("focus", focus);
            return (
              <Link
                key={mode}
                href={`/matrix?${params.toString()}`}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm",
                  view === mode
                    ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                    : "text-muted hover:bg-neutral-100 dark:hover:bg-neutral-800"
                )}
              >
                {VIEW_LABELS[mode]}
              </Link>
            );
          })}
        </div>

        <form className={cn("flex items-center gap-2", view !== "table" && "hidden")}>
          <input type="hidden" name="view" value={view} />
          {focus && <input type="hidden" name="focus" value={focus} />}
          <label className="text-sm text-muted">Filter by type:</label>
          <select
            name="type"
            aria-label="Filter by type"
            defaultValue={typeSlug ?? ""}
            className="input"
          >
            <option value="">All types</option>
            {itemTypeRegistry.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.pluralLabel}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="btn btn-secondary"
          >
            Apply
          </button>
        </form>
      </div>

      {trace ? (
        <DocumentView {...trace} canEdit={canEdit(user.role)} />
      ) : view === "table" ? (
        <TableView items={items} links={links} focusId={focus} />
      ) : (
        map && <TraceMap nodes={map.nodes} edges={map.edges} canWrite={canEdit(user.role)} initialSelected={focus} />
      )}
    </div>
  );
}
