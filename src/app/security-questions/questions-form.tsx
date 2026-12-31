"use client";

import { ActionForm, PasswordField } from "@/components/action-form";
import { SECURITY_QUESTIONS } from "@/lib/domain/securityQuestions";
import { saveQuestionsAction } from "./actions";

export function QuestionsForm({ current }: { current: [string, string] }) {
  return (
    <ActionForm action={saveQuestionsAction} submit="Save security questions" className="mt-4">
      {current.map((chosen, i) => (
        <fieldset key={i} className="flex flex-col gap-1">
          <legend className="text-sm font-medium">Question {i + 1}</legend>
          <select name={`question${i + 1}`} aria-label={`Question ${i + 1}`} required defaultValue={chosen} className="input w-full">
            <option value="" disabled>
              Choose a question…
            </option>
            {Object.entries(SECURITY_QUESTIONS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <input name={`answer${i + 1}`} aria-label={`Answer ${i + 1}`} required autoComplete="off" placeholder="Answer" className="input w-full" />
        </fieldset>
      ))}
      <PasswordField label="Your password" />
    </ActionForm>
  );
}
