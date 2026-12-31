"use client";

import { useState } from "react";
import { ItemStatus } from "@/generated/prisma/enums";
import { manualStatusChoices, statusLabel } from "@/lib/domain/statusRules";
import { updateStatusAction } from "./actions";

export function StatusSelectForm({
  slug,
  traceItemId,
  currentStatus,
}: {
  slug: string;
  traceItemId: string;
  currentStatus: ItemStatus;
}) {
  const [next, setNext] = useState<string>(currentStatus);
  const choices = manualStatusChoices(currentStatus);

  return (
    <form
      action={updateStatusAction}
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        if (next === ItemStatus.RETIRED && !window.confirm("Retire this record? This is permanent.")) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="traceItemId" value={traceItemId} />
      <select
        name="status"
        aria-label="Status"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        className="input"
      >
        {[currentStatus, ...choices].map((status) => (
          <option key={status} value={status}>
            {statusLabel(status)}
          </option>
        ))}
      </select>
      {next !== currentStatus && (
        <button type="submit" className="btn btn-primary btn-sm">
          Change status
        </button>
      )}
    </form>
  );
}
