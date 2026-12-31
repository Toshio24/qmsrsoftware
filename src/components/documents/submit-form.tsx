"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { ActionForm, PasswordField } from "@/components/action-form";
import { submitAction } from "@/app/(shell)/documents/actions";
import { REVIEW_FUNCTIONS } from "@/lib/domain/roles";

type Person = { id: string; fullName: string };

export function SubmitForm({
  documentId,
  reviewers,
  approvers,
}: {
  documentId: string;
  reviewers: Person[];
  approvers: Person[];
}) {
  const [rows, setRows] = useState([0]);

  return (
    <ActionForm action={submitAction.bind(null, documentId)} submit="Sign and submit for review">
      <fieldset className="flex flex-col gap-2">
        <legend className="label">Reviewers</legend>
        {rows.map((row, i) => (
          <div key={row} className="flex gap-1">
            <select name="reviewerId" aria-label={`Reviewer ${i + 1}`} className="input" required defaultValue="">
              <option value="" disabled>
                Person…
              </option>
              {reviewers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </select>
            <select name="reviewerFunction" aria-label={`Reviewer ${i + 1} function`} className="input" required defaultValue="">
              <option value="" disabled>
                Function…
              </option>
              {REVIEW_FUNCTIONS.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            {rows.length > 1 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Remove reviewer ${i + 1}`}
                onClick={() => setRows(rows.filter((r) => r !== row))}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="btn btn-ghost btn-sm self-start"
          onClick={() => setRows([...rows, Math.max(...rows) + 1])}
        >
          <Plus className="h-3.5 w-3.5" />
          Add reviewer
        </button>
      </fieldset>
      <label className="text-sm font-medium">
        Final approver
        <select name="approverId" className="input mt-1" required defaultValue="">
          <option value="" disabled>
            Choose…
          </option>
          {approvers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.fullName}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm font-medium">
        What changed
        <textarea name="changeSummary" required className="input mt-1 min-h-16" />
      </label>
      <PasswordField />
    </ActionForm>
  );
}
