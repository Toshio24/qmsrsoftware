"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { addDocumentLinkAction, removeDocumentLinkAction } from "@/app/(shell)/documents/actions";
import type { TraceDocument, TraceLink } from "@/lib/server/documents/links";
import { revisionLabel } from "@/lib/ddf/catalog";

export type Direction = "to" | "from";

/** The documents linked to one document in one direction. */
export function linked(doc: TraceDocument, direction: Direction, documents: TraceDocument[], links: TraceLink[]) {
  return links
    .filter((l) => (direction === "to" ? l.sourceId : l.targetId) === doc.id)
    .flatMap((l) => {
      const other = documents.find((d) => d.id === (direction === "to" ? l.targetId : l.sourceId));
      return other ? [{ link: l, other }] : [];
    })
    .sort((a, b) => a.other.code.localeCompare(b.other.code));
}

/** Chips for the linked documents, with a picker to add or remove them. */
export function TraceCell({
  doc,
  direction,
  documents,
  links,
  canEdit,
}: {
  doc: TraceDocument;
  direction: Direction;
  documents: TraceDocument[];
  links: TraceLink[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  // A tick shows at once, and falls back by itself if the save is refused.
  const [flipped, flip] = useOptimistic<string | null>(null);
  const current = linked(doc, direction, documents, links);
  const heading = direction === "to" ? `${doc.code} traces to` : `${doc.code} is traced from`;

  const change = (action: () => Promise<{ error?: string }>, ticked?: string) =>
    start(async () => {
      if (ticked) flip(ticked);
      const result = await action();
      setError(result.error);
      router.refresh();
    });

  // Linked the other way round already, so not offered here.
  const opposite = new Set(linked(doc, direction === "to" ? "from" : "to", documents, links).map((x) => x.other.id));
  const wanted = query.trim().toLowerCase();
  const candidates = documents.filter(
    (d) =>
      d.id !== doc.id &&
      !opposite.has(d.id) &&
      (!d.productId || !doc.productId || d.productId === doc.productId) &&
      (!wanted || `${d.code} ${d.title}`.toLowerCase().includes(wanted))
  );

  return (
    <div className="flex flex-wrap items-center gap-1">
      {current.map(({ link, other }) => (
        <span key={link.id} className="flex max-w-full items-center rounded-md border border-line bg-surface text-xs">
          <Link href={`/documents/${other.id}`} title={other.title} className="truncate px-2 py-1 font-mono hover:underline">
            {other.code}
          </Link>
          {canEdit && (
            <button
              type="button"
              aria-label={`Remove link to ${other.code}`}
              disabled={pending}
              className="cursor-pointer rounded-r-md px-1.5 py-1 text-muted hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-800"
              onClick={() => change(() => removeDocumentLinkAction(link.id))}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      {!canEdit && current.length === 0 && <span className="text-xs text-muted">None</span>}
      {canEdit && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={`Add: ${heading}`}
          onClick={() => {
            setQuery("");
            setError(undefined);
            dialog.current?.showModal();
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Link
        </button>
      )}

      <dialog
        ref={dialog}
        aria-label={heading}
        className="panel mx-auto mt-[10vh] w-[min(34rem,92vw)] p-0 text-foreground shadow-xl backdrop:bg-black/40"
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      >
        <div className="flex flex-col gap-2 border-b border-line p-3">
          <p className="text-sm font-semibold">{heading}</p>
          <input
            autoFocus
            aria-label="Find a document"
            placeholder="Find by number or title"
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-1">
          {candidates.map((d) => {
            const existing = current.find((x) => x.other.id === d.id);
            return (
              <li key={d.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
                  <input
                    type="checkbox"
                    checked={Boolean(existing) !== (flipped === d.id)}
                    disabled={pending}
                    onChange={() =>
                      change(
                        () =>
                          existing
                            ? removeDocumentLinkAction(existing.link.id)
                            : addDocumentLinkAction(
                                direction === "to" ? doc.id : d.id,
                                direction === "to" ? d.id : doc.id
                              ),
                        d.id
                      )
                    }
                  />
                  <span className="shrink-0 font-mono text-xs text-muted">{d.code}</span>
                  <span className="min-w-0 flex-1 truncate">{d.title}</span>
                  <span className="shrink-0 text-xs text-muted">Rev. {revisionLabel(d.revisionNumber)}</span>
                </label>
              </li>
            );
          })}
          {candidates.length === 0 && (
            <li className="px-3 py-4 text-sm text-muted">
              {documents.length < 2 ? "Create a second document first." : "No matching documents."}
            </li>
          )}
        </ul>
        <div className="flex items-center justify-between border-t border-line p-2">
          <span className="px-2 text-xs text-muted">{pending ? "Saving…" : "Changes save as you tick."}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => dialog.current?.close()}>
            Done
          </button>
        </div>
      </dialog>
    </div>
  );
}
