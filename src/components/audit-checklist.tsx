"use client";

import { useState } from "react";
import { AUDIT_CHECKLIST, AUDIT_ITEMS, RATINGS, auditScore } from "@/lib/domain/auditChecklist";

/** The audit questions, with the score worked out as they are answered. */
export function AuditChecklist() {
  const [ratings, setRatings] = useState<string[]>(() => AUDIT_ITEMS.map(() => ""));
  const answered = ratings.filter(Boolean).length;
  const { score, minor, major, verdict } = auditScore(ratings);

  return (
    <div className="flex flex-col gap-4">
      {AUDIT_CHECKLIST.map((group) => (
        <fieldset key={group.area} className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold">{group.area}</legend>
          {group.items.map((item) => {
            const i = AUDIT_ITEMS.indexOf(item);
            return (
              <div key={item} className="grid items-center gap-1 sm:grid-cols-[1fr_10rem]">
                <label htmlFor={`rating-${i}`}>{item}</label>
                <select
                  id={`rating-${i}`}
                  name={`rating:${i}`}
                  required
                  className="input"
                  defaultValue=""
                  onChange={(e) => setRatings((all) => all.map((r, n) => (n === i ? e.target.value : r)))}
                >
                  <option value="">Choose</option>
                  {RATINGS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
                <input
                  name={`note:${i}`}
                  aria-label={`Evidence or note: ${item}`}
                  placeholder="Evidence seen or note"
                  maxLength={500}
                  className="input sm:col-span-2"
                />
              </div>
            );
          })}
        </fieldset>
      ))}
      <p aria-live="polite" className="panel p-3 font-medium">
        {answered} of {AUDIT_ITEMS.length} answered
        {score !== null && ` · Score ${score} of 100 · ${minor} minor, ${major} major`}
        {answered === AUDIT_ITEMS.length && ` · ${verdict}`}
      </p>
    </div>
  );
}
