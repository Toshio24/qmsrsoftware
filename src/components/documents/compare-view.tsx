"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getSchema, Mark, type JSONContent } from "@tiptap/core";
import { DOMSerializer } from "@tiptap/pm/model";
import { documentExtensions } from "@/lib/editor/extensions";
import { compareBlocks, type Row } from "@/lib/editor/diff";
import { cn } from "@/lib/utils";

const diffMark = (name: string, tag: string) =>
  Mark.create({ name, renderHTML: () => [tag, { class: name }, 0] });

const schema = getSchema([
  ...documentExtensions({ collaborative: false }),
  diffMark("diffAdded", "ins"),
  diffMark("diffRemoved", "del"),
]);
const serializer = DOMSerializer.fromSchema(schema);

/** One block, built through the schema (never from raw HTML). */
function Block({ node }: { node: JSONContent }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    host.current?.replaceChildren(serializer.serializeNode(schema.nodeFromJSON(node)));
  }, [node]);
  return <div ref={host} className="rich-content compare" />;
}

export type Version = { label: string; title: string; content: JSONContent };

const LABELS: Record<Row["kind"], string> = {
  same: "",
  added: "Added",
  removed: "Removed",
  changed: "Changed",
  formatted: "Formatting changed",
};

/** The controlled revision beside the one awaiting signature. */
export function CompareView({ before, after }: { before: Version; after: Version }) {
  const rows = useMemo(() => {
    const titled = (v: Version) => [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: v.title }] },
      ...(v.content.content ?? []),
    ];
    return compareBlocks(titled(before), titled(after));
  }, [before, after]);
  const [onlyChanges, setOnlyChanges] = useState(false);
  const changes = rows.filter((r) => r.kind !== "same").length;

  const cell = (row: Row, side: "before" | "after") => {
    const node = row[side];
    const changed = row.kind !== "same";
    return (
      <div
        className={cn(
          "min-w-0 rounded px-3 py-1.5",
          changed && node && side === "before" && "bg-red-50 dark:bg-red-950/40",
          changed && node && side === "after" && "bg-green-50 dark:bg-green-950/40",
          row.kind === "formatted" && "!bg-amber-50 dark:!bg-amber-950/40",
          !node && "hidden border border-dashed border-line md:block"
        )}
      >
        {changed && node && (
          <p className="mb-0.5 text-[11px] font-semibold text-muted">
            {LABELS[row.kind]}
            <span className="md:hidden"> · {side === "before" ? before.label : after.label}</span>
          </p>
        )}
        {node && <Block node={node} />}
      </div>
    );
  };

  return (
    <div className="panel p-3" data-testid="compare">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <p className="font-semibold">
          {changes === 0 ? "No changes" : `${changes} changed block${changes === 1 ? "" : "s"}`}
        </p>
        <label className="flex items-center gap-1.5 text-muted">
          <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} />
          Show only changes
        </label>
      </div>
      <div className="mb-1 hidden grid-cols-2 gap-3 border-b border-line pb-1 text-sm font-semibold md:grid">
        <p className="px-3">{before.label}</p>
        <p className="px-3">{after.label}</p>
      </div>
      <div className="flex flex-col gap-1">
        {rows.map((row, i) =>
          onlyChanges && row.kind === "same" ? null : (
            <div key={i} className="grid grid-cols-1 gap-x-3 gap-y-1 md:grid-cols-2">
              {cell(row, "before")}
              {cell(row, "after")}
            </div>
          )
        )}
      </div>
    </div>
  );
}
