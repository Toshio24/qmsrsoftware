"use client";

import { statusLabel } from "@/lib/domain/statusRules";
import { useActionState, useMemo, useState } from "react";
import type { AddLinkFormState } from "./link-actions";

type CandidateItem = { id: string; humanCode: string; title: string; status: string };
type RuleOption = { linkType: string; label: string; targetTypes: string[] };

export function AddLinkForm({
  action,
  rules,
  candidateItemsByType,
  typeLabelByType,
}: {
  action: (prevState: AddLinkFormState, formData: FormData) => Promise<AddLinkFormState>;
  rules: RuleOption[];
  candidateItemsByType: Record<string, CandidateItem[]>;
  typeLabelByType: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [linkType, setLinkType] = useState(rules[0]?.linkType ?? "");

  const selectedRule = rules.find((r) => r.linkType === linkType);
  const targetOptions = useMemo(() => {
    if (!selectedRule) return [];
    return selectedRule.targetTypes.flatMap((t) =>
      (candidateItemsByType[t] ?? []).map((item) => ({
        ...item,
        typeLabel: typeLabelByType[t] ?? t,
      }))
    );
  }, [selectedRule, candidateItemsByType, typeLabelByType]);

  if (rules.length === 0) {
    return (
      <p className="text-sm text-muted">
        No outgoing relationship types are defined starting from this item type.
      </p>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex-1">
        <label className="text-sm font-medium">This item…</label>
        <select
          name="linkType"
            aria-label="Relationship"
          value={linkType}
          onChange={(e) => setLinkType(e.target.value)}
          className="input mt-1 w-full"
        >
          {rules.map((r) => (
            <option key={r.linkType} value={r.linkType}>
              {r.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex-1">
        <label className="text-sm font-medium">Target item</label>
        <select
          name="targetItemId"
            aria-label="Target item"
          defaultValue=""
          className="input mt-1 w-full"
        >
          <option value="">— None —</option>
          {targetOptions.map((item) => (
            <option key={item.id} value={item.id}>
              [{item.typeLabel}] {item.humanCode} — {item.title} ({statusLabel(item.status)})
            </option>
          ))}
        </select>
      </div>
      <button
        type="submit"
        disabled={pending}
        className="btn btn-primary"
      >
        {pending ? "Linking…" : "Add link"}
      </button>
      {state.error && <p className="text-sm text-red-600 sm:basis-full">{state.error}</p>}
    </form>
  );
}
