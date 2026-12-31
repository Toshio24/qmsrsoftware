import Link from "next/link";
import { notFound } from "next/navigation";
import { deriveRowTitle, getItemTypeConfig, getItemTypeConfigBySlug, DESIGN_CONTROL_TYPES, RISK_MANAGEMENT_TYPES } from "@/lib/domain/itemTypes";
import { ItemType } from "@/generated/prisma/enums";
import { countRetiredItems, listItemsWithCurrentVersion } from "@/lib/server/repository/items";
import {
  getFolder,
  getFolderChildren,
  getFolderPath,
  getFoldersFlatForType,
} from "@/lib/server/repository/folders";
import { getAllActiveLinks } from "@/lib/server/repository/links";
import { computeCoverageGaps } from "@/lib/server/repository/gaps";
import { getTraceMap } from "@/lib/server/repository/traceMap";
import { TraceMap } from "@/components/trace/trace-map";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProduct } from "@/lib/auth/currentProduct";
import { isProductScopedType } from "@/lib/domain/itemTypes";
import { cn } from "@/lib/utils";
import { canEdit } from "@/lib/domain/roles";
import { classifyRisk } from "@/lib/domain/riskMatrix";
import { BoardView } from "./board-view";
import { FolderBrowser } from "./folder-browser";

const VIEW_MODES = ["list", "board", "map"] as const;
const VIEW_LABELS = { list: "Table", board: "Board", map: "Map" };
type ViewMode = (typeof VIEW_MODES)[number];

const SORT_COLUMNS = ["code", "title", "status"] as const;
type SortColumn = (typeof SORT_COLUMNS)[number];

export default async function ItemTypeListPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string }>;
  searchParams: Promise<{ view?: string; folder?: string; retired?: string; sort?: string; dir?: string }>;
}) {
  const viewer = await requireUser();
  const canWrite = canEdit(viewer.role);

  const { type: slug } = await params;
  const config = getItemTypeConfigBySlug(slug);
  if (!config) notFound();

  const {
    view: viewParam,
    folder: folderParam,
    retired: retiredParam,
    sort: sortParam,
    dir: dirParam,
  } = await searchParams;
  const view: ViewMode = (VIEW_MODES as readonly string[]).includes(viewParam ?? "")
    ? (viewParam as ViewMode)
    : "list";
  const showRetired = retiredParam === "1";
  const sortColumn: SortColumn | null = (SORT_COLUMNS as readonly string[]).includes(sortParam ?? "")
    ? (sortParam as SortColumn)
    : null;
  const sortDir: "asc" | "desc" = dirParam === "desc" ? "desc" : "asc";

  const scoped = isProductScopedType(config.type);
  const product = scoped ? await getCurrentProduct() : null;
  const productId = product?.id ?? null;

  // A folder id from another item type or product (or a stale/bad one) is
  // treated as root rather than erroring — folders are scoped per item type
  // and, for product-scoped types, per product too.
  let currentFolderId: string | null = null;
  if (folderParam) {
    const folder = await getFolder(folderParam);
    if (folder && folder.itemType === config.type && folder.productId === productId) {
      currentFolderId = folder.id;
    }
  }

  let listContent: React.ReactNode;
  let totalCount: number;
  let retiredCount: number;

  if (view === "list") {
    const [subfolders, rows, folderPath, allFoldersFlat, retiredHiddenCount] = await Promise.all([
      getFolderChildren(config.type, currentFolderId, scoped ? productId : undefined),
      listItemsWithCurrentVersion(config.type, currentFolderId, {
        includeRetired: showRetired,
        productId: scoped ? productId : undefined,
      }),
      currentFolderId ? getFolderPath(currentFolderId) : Promise.resolve([]),
      getFoldersFlatForType(config.type, scoped ? productId : undefined),
      countRetiredItems(config.type, currentFolderId, scoped ? productId : undefined),
    ]);
    totalCount = rows.length;
    retiredCount = retiredHiddenCount;

    // What each record is linked to, and what it still lacks.
    const [links, gaps] = await Promise.all([getAllActiveLinks(), computeCoverageGaps(productId ?? undefined)]);
    const linkedByItemId: Record<string, { id: string; humanCode: string; href: string }[]> = {};
    for (const link of links) {
      for (const [mine, other] of [
        [link.sourceItem, link.targetItem],
        [link.targetItem, link.sourceItem],
      ] as const) {
        if (other.status === "RETIRED") continue;
        (linkedByItemId[mine.id] ??= []).push({
          id: link.id,
          humanCode: other.humanCode,
          href: `/items/${getItemTypeConfig(other.itemType).slug}/${other.id}`,
        });
      }
    }
    const missingByItemId: Record<string, string[]> = {};
    for (const gap of gaps) {
      for (const item of gap.gapItems) (missingByItemId[item.id] ??= []).push(gap.rule.missing);
    }

    const showAcceptabilityColumn = config.type === ItemType.RISK_ITEM;

    let listItems = rows.map(({ item, version }) => ({
      id: item.id,
      humanCode: item.humanCode,
      title: deriveRowTitle(config, item, version),
      status: item.status,
      acceptability: showAcceptabilityColumn
        ? classifyRisk(
            version?.severityInitial as number | null,
            version?.probabilityInitial as number | null
          )
        : undefined,
    }));

    if (sortColumn) {
      const key = sortColumn === "code" ? "humanCode" : sortColumn;
      listItems = [...listItems].sort((a, b) => {
        const cmp = a[key].localeCompare(b[key], undefined, { numeric: true, sensitivity: "base" });
        return sortDir === "asc" ? cmp : -cmp;
      });
    }

    const sortHrefFor = (column: SortColumn) => {
      const p = new URLSearchParams();
      if (currentFolderId) p.set("folder", currentFolderId);
      if (showRetired) p.set("retired", "1");
      p.set("sort", column);
      p.set("dir", sortColumn === column && sortDir === "asc" ? "desc" : "asc");
      return `/items/${config.slug}?${p.toString()}`;
    };
    const sortHrefs: Record<SortColumn, string> = {
      code: sortHrefFor("code"),
      title: sortHrefFor("title"),
      status: sortHrefFor("status"),
    };

    listContent = (
      <FolderBrowser
        canWrite={canWrite}
        slug={config.slug}
        itemLabel={config.label}
        pluralLabel={config.pluralLabel}
        currentFolderId={currentFolderId}
        folderPath={folderPath}
        subfolders={subfolders}
        items={listItems}
        allFoldersFlat={allFoldersFlat}
        linkedItemsByItemId={linkedByItemId}
        missingByItemId={missingByItemId}
        showAcceptabilityColumn={showAcceptabilityColumn}
        sortColumn={sortColumn}
        sortDir={sortDir}
        sortHrefs={sortHrefs}
      />
    );
  } else if (view === "board") {
    const [rows, retiredHiddenCount] = await Promise.all([
      listItemsWithCurrentVersion(config.type, undefined, {
        includeRetired: showRetired,
        productId: scoped ? productId : undefined,
      }),
      countRetiredItems(config.type, undefined, scoped ? productId : undefined),
    ]);
    totalCount = rows.length;
    retiredCount = retiredHiddenCount;
    listContent = (
      <BoardView
        slug={config.slug}
        canWrite={canWrite}
        showRetired={showRetired}
        cards={rows.map(({ item, version }) => ({
          id: item.id,
          code: item.humanCode,
          title: deriveRowTitle(config, item, version),
          status: item.status,
        }))}
      />
    );
  } else {
    const map = await getTraceMap(productId ?? (await getCurrentProduct())?.id ?? null, config.type);
    totalCount = map.nodes.filter((n) => n.type === config.type).length;
    retiredCount = 0;
    listContent = <TraceMap key={config.type} nodes={map.nodes} edges={map.edges} canWrite={canWrite} focusType={config.type} />;
  }

  const retiredToggleHref = (() => {
    const p = new URLSearchParams();
    if (viewParam) p.set("view", viewParam);
    if (currentFolderId) p.set("folder", currentFolderId);
    if (!showRetired) p.set("retired", "1");
    const qs = p.toString();
    return `/items/${config.slug}${qs ? `?${qs}` : ""}`;
  })();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="page-title">{scoped ? "Records" : config.pluralLabel}</h1>
            {product && (
              <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-medium text-white dark:bg-neutral-100 dark:text-neutral-900">
                {product.name}
              </span>
            )}
          </div>
          <p className="text-sm text-muted">
            {totalCount} item{totalCount === 1 ? "" : "s"}
            {retiredCount > 0 && (
              <>
                {" · "}
                <Link href={retiredToggleHref} className="underline-offset-2 hover:underline">
                  {showRetired
                    ? "hide retired"
                    : `${retiredCount} retired hidden — show`}
                </Link>
              </>
            )}
          </p>
        </div>
        {/* The table has its own, next to "New folder". */}
        {view !== "list" && canWrite && (
          <Link
            href={
              currentFolderId
                ? `/items/${config.slug}/new?folder=${currentFolderId}`
                : `/items/${config.slug}/new`
            }
            className="btn btn-primary"
          >
            New {config.label}
          </Link>
        )}
      </div>

      {scoped && (
        <nav className="flex flex-wrap gap-1" aria-label="Record type">
          {[...DESIGN_CONTROL_TYPES, ...RISK_MANAGEMENT_TYPES].map((type) => {
            const other = getItemTypeConfig(type);
            return (
              <Link
                key={type}
                href={`/items/${other.slug}${view === "list" ? "" : `?view=${view}`}`}
                aria-current={type === config.type ? "page" : undefined}
                className={cn("btn btn-sm", type === config.type ? "btn-primary" : "btn-secondary")}
              >
                {other.pluralLabel}
              </Link>
            );
          })}
        </nav>
      )}

      <nav className="flex gap-1 border-b border-line" aria-label="View">
        {VIEW_MODES.map((mode) => {
          const p = new URLSearchParams({ view: mode });
          if (currentFolderId) p.set("folder", currentFolderId);
          if (showRetired) p.set("retired", "1");
          return (
            <Link
              key={mode}
              href={`/items/${config.slug}?${p.toString()}`}
              aria-current={view === mode ? "page" : undefined}
              className={cn(
                "-mb-px border-b-2 px-3 py-1.5 text-sm",
                view === mode
                  ? "border-neutral-900 font-medium dark:border-neutral-100"
                  : "border-transparent text-muted hover:text-neutral-700 dark:hover:text-neutral-300"
              )}
            >
              {VIEW_LABELS[mode]}
            </Link>
          );
        })}
      </nav>

      {listContent}
    </div>
  );
}
