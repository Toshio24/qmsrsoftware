"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FilePlus, Folder as FolderIcon, FolderPlus, Pencil, Trash2 } from "lucide-react";
import { useActionState } from "react";
import { cn } from "@/lib/utils";
import { statusBadgeClasses } from "@/lib/domain/formatField";
import { statusLabel } from "@/lib/domain/statusRules";
import { ConfirmButton } from "@/components/confirm-button";
import { ACCEPTABILITY_BADGE_CLASSES, ACCEPTABILITY_LABEL, type RiskAcceptability } from "@/lib/domain/riskMatrix";
import {
  createFolderAction,
  deleteFolderAction,
  moveItemToFolderAction,
  renameFolderAction,
  type FolderFormState,
} from "./folder-actions";

type FolderNode = { id: string; name: string };
type FlatFolder = { id: string; name: string; depth: number };
type ItemNode = {
  id: string;
  humanCode: string;
  title: string;
  status: string;
  /** Risk Analysis only — the initial-risk acceptability verdict, for an
   * optional extra column (see `acceptabilityColumnLabel` below). */
  acceptability?: RiskAcceptability | null;
};

function NewFolderForm({
  action,
  onDone,
}: {
  action: (prevState: FolderFormState, formData: FormData) => Promise<FolderFormState>;
  onDone: () => void;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(async (prev: FolderFormState, fd: FormData) => {
    const result = await action(prev, fd);
    if (!result.error) {
      router.refresh();
      onDone();
    }
    return result;
  }, {});

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input
        name="name"
        autoFocus
        required
        placeholder="Folder name"
        maxLength={100}
        className="input"
      />
      <button
        type="submit"
        disabled={pending}
        className="btn btn-primary"
      >
        {pending ? "Creating…" : "Create"}
      </button>
      <button type="button" onClick={onDone} className="text-sm text-muted hover:underline">
        Cancel
      </button>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}

function FolderCard({
  slug,
  currentFolderId,
  folder,
  isDragOver,
  onDragOver,
  onDragLeave,
  onDrop,
  canWrite,
}: {
  canWrite: boolean;
  slug: string;
  currentFolderId: string | null;
  folder: FolderNode;
  isDragOver: boolean;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
}) {
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);

  if (renaming) {
    return (
      <form
        action={async (fd) => {
          await renameFolderAction(fd);
          router.refresh();
          setRenaming(false);
        }}
        className="flex items-center gap-1 rounded-lg border border-neutral-300 p-2 dark:border-neutral-700"
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="folderId" value={folder.id} />
        <input
          name="name"
          defaultValue={folder.name}
          maxLength={100}
          autoFocus
          required
          className="input min-w-0 flex-1"
        />
        <button type="submit" className="text-xs text-neutral-600 hover:underline dark:text-neutral-400">
          Save
        </button>
        <button type="button" onClick={() => setRenaming(false)} className="text-xs text-muted hover:underline">
          Cancel
        </button>
      </form>
    );
  }

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg border p-2.5 transition-colors",
        isDragOver
          ? "border-blue-500 bg-blue-50 dark:bg-blue-950/40"
          : "border-neutral-200 dark:border-neutral-800"
      )}
    >
      <Link
        href={`/items/${slug}?folder=${folder.id}`}
        className="flex min-w-0 flex-1 items-center gap-2 text-sm"
      >
        <FolderIcon className="h-4 w-4 shrink-0 text-amber-500" />
        <span className="truncate">{folder.name}</span>
      </Link>
      {canWrite && <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => setRenaming(true)}
          aria-label={`Rename ${folder.name}`}
          className="text-muted hover:text-neutral-700 dark:hover:text-neutral-200"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <form
          action={async (fd) => {
            await deleteFolderAction(fd);
          }}
        >
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="folderId" value={folder.id} />
          <input type="hidden" name="currentFolderId" value={currentFolderId ?? ""} />
          <ConfirmButton
            message={`Delete the folder "${folder.name}"? Its contents move up a level.`}
            aria-label={`Delete ${folder.name}`}
            className="text-muted hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </ConfirmButton>
        </form>
      </div>}
    </div>
  );
}

type SortColumn = "code" | "title" | "status";

function SortableHeader({
  label,
  column,
  href,
  activeColumn,
  activeDir,
}: {
  label: string;
  column: SortColumn;
  href: string;
  activeColumn: SortColumn | null;
  activeDir: "asc" | "desc";
}) {
  const isActive = activeColumn === column;
  return (
    <th className="whitespace-nowrap px-3 py-2">
      <Link href={href} className="inline-flex items-center gap-1 hover:text-neutral-700 dark:hover:text-neutral-300">
        {label}
        <span className={cn("text-[10px]", !isActive && "opacity-30")}>
          {isActive ? (activeDir === "asc" ? "▲" : "▼") : "▲"}
        </span>
      </Link>
    </th>
  );
}

export function FolderBrowser({
  canWrite,
  slug,
  itemLabel,
  pluralLabel,
  currentFolderId,
  folderPath,
  subfolders,
  items,
  allFoldersFlat,
  linkedItemsByItemId,
  missingByItemId,
  showAcceptabilityColumn = false,
  sortColumn = null,
  sortDir = "asc",
  sortHrefs,
}: {
  canWrite: boolean;
  slug: string;
  itemLabel: string;
  pluralLabel: string;
  currentFolderId: string | null;
  folderPath: FolderNode[];
  subfolders: FolderNode[];
  items: ItemNode[];
  allFoldersFlat: FlatFolder[];
  linkedItemsByItemId: Record<string, { id: string; humanCode: string; href: string }[]>;
  missingByItemId: Record<string, string[]>;
  /** Risk Analysis only — shows each item's initial-risk acceptability. */
  showAcceptabilityColumn?: boolean;
  sortColumn?: SortColumn | null;
  sortDir?: "asc" | "desc";
  /** Precomputed hrefs (server-built — functions can't cross to a Client
   * Component) for each sortable column, toggling direction when clicked
   * again on the already-active column. Omit to hide sort controls. */
  sortHrefs?: Record<SortColumn, string>;
}) {
  const router = useRouter();
  const [dragOverTarget, setDragOverTarget] = useState<string | "root" | null>(null);
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function moveItem(itemId: string, targetFolderId: string | null) {
    setError(null);
    const result = await moveItemToFolderAction(slug, itemId, targetFolderId);
    if (result?.error) setError(result.error);
    router.refresh();
  }

  function dropHandlers(targetKey: string | "root", targetFolderId: string | null) {
    return {
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault();
        setDragOverTarget(targetKey);
      },
      onDragLeave: () => setDragOverTarget((t) => (t === targetKey ? null : t)),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        setDragOverTarget(null);
        const itemId = e.dataTransfer.getData("text/plain");
        if (itemId) moveItem(itemId, targetFolderId);
      },
    };
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex flex-wrap items-center gap-1 text-sm">
          <span
            {...dropHandlers("root", null)}
            className={cn(
              "rounded px-1.5 py-0.5",
              dragOverTarget === "root" && "bg-blue-50 ring-1 ring-blue-400 dark:bg-blue-950/40"
            )}
          >
            <Link href={`/items/${slug}`} className="hover:underline">
              All {pluralLabel}
            </Link>
          </span>
          {folderPath.map((f, i) => {
            const isLast = i === folderPath.length - 1;
            const crumb = (
              <span
                {...(!isLast ? dropHandlers(f.id, f.id) : {})}
                className={cn(
                  "rounded px-1.5 py-0.5",
                  !isLast && dragOverTarget === f.id && "bg-blue-50 ring-1 ring-blue-400 dark:bg-blue-950/40",
                  isLast && "font-medium"
                )}
              >
                {isLast ? f.name : <Link href={`/items/${slug}?folder=${f.id}`} className="hover:underline">{f.name}</Link>}
              </span>
            );
            return (
              <span key={f.id} className="flex items-center gap-1">
                <span className="text-muted">/</span>
                {crumb}
              </span>
            );
          })}
        </nav>

        {canWrite && <div className="flex flex-wrap items-center gap-2">
          <Link
            href={
              currentFolderId
                ? `/items/${slug}/new?folder=${currentFolderId}`
                : `/items/${slug}/new`
            }
            className="btn btn-primary"
          >
            <FilePlus className="h-4 w-4" />
            New {itemLabel}
          </Link>
          <button
            type="button"
            onClick={() => setShowNewFolder((v) => !v)}
            className="btn btn-secondary"
          >
            <FolderPlus className="h-4 w-4" />
            New folder
          </button>
        </div>}
      </div>

      {showNewFolder && (
        <NewFolderForm
          action={createFolderAction.bind(null, slug, currentFolderId)}
          onDone={() => setShowNewFolder(false)}
        />
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      {subfolders.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {subfolders.map((folder) => (
            <FolderCard
              key={folder.id}
              slug={slug}
              currentFolderId={currentFolderId}
              folder={folder}
              canWrite={canWrite}
              isDragOver={dragOverTarget === folder.id}
              {...dropHandlers(folder.id, folder.id)}
            />
          ))}
        </div>
      )}

      {items.length === 0 && subfolders.length === 0 ? (
        <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-muted dark:border-neutral-700">
          No {itemLabel.toLowerCase()} here yet.
          {canWrite && <>{" "}
          <Link
            href={
              currentFolderId
                ? `/items/${slug}/new?folder=${currentFolderId}`
                : `/items/${slug}/new`
            }
            className="underline"
          >
            Create one
          </Link>{" "}
          or drag one in from another folder.
          </>}
        </p>
      ) : items.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-xs uppercase text-muted dark:border-neutral-800 dark:bg-neutral-900">
              <tr>
                {sortHrefs ? (
                  <SortableHeader
                    label="Code"
                    column="code"
                    href={sortHrefs.code}
                    activeColumn={sortColumn}
                    activeDir={sortDir}
                  />
                ) : (
                  <th className="whitespace-nowrap px-3 py-2">Code</th>
                )}
                {sortHrefs ? (
                  <SortableHeader
                    label="Title"
                    column="title"
                    href={sortHrefs.title}
                    activeColumn={sortColumn}
                    activeDir={sortDir}
                  />
                ) : (
                  <th className="px-3 py-2">Title</th>
                )}
                <th className="px-3 py-2">Linked to</th>
                <th className="px-3 py-2">Missing</th>
                {showAcceptabilityColumn && (
                  <th className="whitespace-nowrap px-3 py-2">Acceptability</th>
                )}
                {sortHrefs ? (
                  <SortableHeader
                    label="Status"
                    column="status"
                    href={sortHrefs.status}
                    activeColumn={sortColumn}
                    activeDir={sortDir}
                  />
                ) : (
                  <th className="px-3 py-2">Status</th>
                )}
                {canWrite && <th className="px-3 py-2">Folder</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.id}
                  draggable={canWrite}
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", item.id)}
                  className={cn(canWrite && "cursor-move", "border-b border-neutral-100 last:border-0 hover:bg-neutral-50 dark:border-neutral-900 dark:hover:bg-neutral-900")}
                  title={canWrite ? "Drag onto a folder or breadcrumb to file it" : undefined}
                >
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                    <Link href={`/items/${slug}/${item.id}`} className="hover:underline">
                      {item.humanCode}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <Link href={`/items/${slug}/${item.id}`} className="wrap-anywhere hover:underline">
                      {item.title}
                    </Link>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {(linkedItemsByItemId[item.id] ?? []).map((target) => (
                      <Link key={target.id} href={target.href} className="mr-2 inline-block hover:underline">
                        {target.humanCode}
                      </Link>
                    ))}
                    {!linkedItemsByItemId[item.id] && <span className="text-muted">—</span>}
                  </td>
                  <td className="px-3 py-2 text-xs text-red-700 dark:text-red-400">
                    {missingByItemId[item.id]?.join(", ") ?? <span className="text-muted">—</span>}
                  </td>
                  {showAcceptabilityColumn && (
                    <td className="whitespace-nowrap px-3 py-2">
                      {item.acceptability ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs ${ACCEPTABILITY_BADGE_CLASSES[item.acceptability]}`}
                        >
                          {ACCEPTABILITY_LABEL[item.acceptability]}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">Not yet assessed</span>
                      )}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${statusBadgeClasses(item.status)}`}>
                      {statusLabel(item.status)}
                    </span>
                  </td>
                  {canWrite && <td className="px-3 py-2">
                    <select
                      aria-label={`Folder for ${item.humanCode}`}
                      value={currentFolderId ?? ""}
                      onChange={(e) => moveItem(item.id, e.target.value || null)}
                      className="input"
                    >
                      <option value="">— Root / Unfiled —</option>
                      {allFoldersFlat.map((f) => (
                        <option key={f.id} value={f.id}>
                          {"  ".repeat(f.depth)}
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
