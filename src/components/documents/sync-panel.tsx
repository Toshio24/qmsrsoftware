"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { syncAction, type SyncResult } from "@/app/(shell)/documents/sync-actions";
import type { PlanEntry, SyncPlan } from "@/lib/server/traceSync";

function Group({ title, items }: { title: string; items: React.ReactNode[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="text-xs font-semibold text-muted">
        {title} ({items.length})
      </h3>
      <ul className="mt-1 flex flex-col gap-1 text-sm">
        {items.map((item, i) => (
          <li key={i} className="break-words">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

const entry = (e: PlanEntry) => (
  <>
    <span className="font-mono text-xs">{e.code ?? e.key}</span> <span className="text-muted">{e.typeLabel}:</span> {e.title}
    {e.changed && <span className="block text-xs text-muted">Changes: {e.changed.join(", ")}</span>}
    {e.note && <span className="block text-xs text-amber-700 dark:text-amber-400">{e.note}</span>}
  </>
);

function Plan({ plan }: { plan: SyncPlan }) {
  const arrow = (l: { from: string; to: string }) => (
    <span className="font-mono text-xs">
      {l.from} → {l.to}
    </span>
  );
  return (
    <div className="flex flex-col gap-3">
      <Group title="New records" items={plan.create.map(entry)} />
      <Group title="Updated records" items={plan.update.map(entry)} />
      <Group title="New links" items={plan.link.map(arrow)} />
      <Group title="Links removed" items={plan.unlink.map(arrow)} />
      <Group
        title="Rows left out"
        items={plan.skipped.map((s) => (
          <>
            <span className="font-mono text-xs">{s.key}</span> {s.reason}
          </>
        ))}
      />
      <Group
        title="References that match nothing"
        items={plan.unknown.map((u) => (
          <>
            <span className="font-mono text-xs">{u.key}</span> points to “{u.ref}”. Sync the document that lists it, or fix the ID.
          </>
        ))}
      />
      <Group
        title="No longer in this document (kept; retire on the record if unwanted)"
        items={plan.gone.map((g) => (
          <span key={g.key} className="font-mono text-xs">{g.code}</span>
        ))}
      />
      {plan.unchanged > 0 && <p className="text-xs text-muted">{plan.unchanged} already up to date.</p>}
    </div>
  );
}

export function SyncPanel({ documentId }: { documentId: string }) {
  const [result, setResult] = useState<SyncResult>();
  const [pending, start] = useTransition();
  const run = (apply: boolean) =>
    start(async () => setResult(await syncAction(documentId, apply)));

  const plan = result && "plan" in result ? result.plan : undefined;
  const applied = result && "applied" in result && result.applied;
  const changes = plan ? plan.create.length + plan.update.length + plan.link.length + plan.unlink.length : 0;
  const empty = plan && changes + plan.unchanged + plan.skipped.length + plan.gone.length === 0;

  return (
    <section className="panel flex flex-col gap-3 p-3">
      <h2 className="text-sm font-semibold">Trace matrix</h2>
      <p className="text-xs text-muted">
        Turns this document’s table rows into records and links them. Give each row an ID, and name those IDs in the
        “Traces to” or “Satisfies” columns. You see every change before it happens.
      </p>
      <button type="button" className="btn btn-primary self-start" disabled={pending} onClick={() => run(false)}>
        <RefreshCw className="h-4 w-4" />
        {pending ? "Working…" : "Sync to trace matrix"}
      </button>
      {result && "error" in result && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {result.error}
        </p>
      )}
      {plan && (
        <>
          {applied && (
            <p role="status" className="text-sm font-medium">
              Done. <Link href="/matrix" className="link">Open the map</Link>
            </p>
          )}
          {empty ? (
            <p className="text-sm text-muted">
              No rows to sync. Tables need an ID column plus one of: User need, Requirement, Hazard, Test case or
              Satisfies.
            </p>
          ) : (
            <Plan plan={plan} />
          )}
          {!applied && changes > 0 && (
            <div className="flex gap-2">
              <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(true)}>
                Apply {changes} {changes === 1 ? "change" : "changes"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setResult(undefined)}>
                Cancel
              </button>
            </div>
          )}
          {!applied && changes === 0 && !empty && <p className="text-sm text-muted">Nothing to change.</p>}
        </>
      )}
    </section>
  );
}
