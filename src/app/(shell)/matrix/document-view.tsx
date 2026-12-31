"use client";

import { useState } from "react";
import Link from "next/link";
import { linked, TraceCell } from "@/components/documents/trace-links";
import { StatusBadge } from "@/components/status-badge";
import type { TraceDocument, TraceLink } from "@/lib/server/documents/links";
import { revisionLabel } from "@/lib/ddf/catalog";

export function DocumentView({
  documents,
  links,
  canEdit,
}: {
  documents: TraceDocument[];
  links: TraceLink[];
  canEdit: boolean;
}) {
  const [query, setQuery] = useState("");
  const [unlinkedOnly, setUnlinkedOnly] = useState(false);
  const isLinked = new Set(links.flatMap((l) => [l.sourceId, l.targetId]));
  const live = documents.filter((d) => d.status !== "OBSOLETE" || isLinked.has(d.id));
  const unlinked = live.filter((d) => !isLinked.has(d.id)).length;
  const wanted = query.trim().toLowerCase();
  const shown = live.filter(
    (d) => (!unlinkedOnly || !isLinked.has(d.id)) && (!wanted || `${d.code} ${d.title}`.toLowerCase().includes(wanted))
  );

  if (documents.length === 0) {
    return (
      <p className="panel p-4 text-sm text-muted">
        No documents yet.{" "}
        <Link href="/design-file" className="link">
          Start one from the Design Development File
        </Link>
        .
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          aria-label="Filter documents"
          placeholder="Filter by number or title"
          className="input max-w-xs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={unlinkedOnly} onChange={(e) => setUnlinkedOnly(e.target.checked)} />
          Only documents with no links ({unlinked})
        </label>
        <a href="/api/exports/document-trace/csv" className="btn btn-secondary ml-auto">
          Export CSV
        </a>
      </div>

      <div className="panel overflow-x-auto">
        <table className="table-base min-w-[42rem]">
          <thead>
            <tr>
              <th className="w-2/5">Document</th>
              <th>Traces to</th>
              <th>Traced from</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((doc) => (
              <tr key={doc.id} data-code={doc.code}>
                <td className="align-top">
                  <Link href={`/documents/${doc.id}`} className="block">
                    <span className="font-mono text-xs text-muted">{doc.code}</span>
                    <span className="block font-medium wrap-anywhere hover:underline">{doc.title}</span>
                  </Link>
                  <span className="mt-1 flex items-center gap-2 text-xs text-muted">
                    Rev. {revisionLabel(doc.revisionNumber)}
                    <StatusBadge status={doc.status as never} />
                  </span>
                </td>
                {(["to", "from"] as const).map((direction) => (
                  <td key={direction} className="align-top">
                    {linked(doc, direction, documents, links).length === 0 && !canEdit ? (
                      <span className="text-xs text-muted">None</span>
                    ) : (
                      <TraceCell doc={doc} direction={direction} documents={documents} links={links} canEdit={canEdit} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={3} className="text-muted">
                  Nothing matches.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
