"use client";

import { ActionForm } from "@/components/action-form";
import { recoverAction } from "./actions";

export function RecoverForm({ username, questions }: { username: string; questions: [string, string] }) {
  return (
    <ActionForm action={recoverAction.bind(null, username)} submit="Unlock and sign in" className="mt-4">
      {questions.map((question, i) => (
        <label key={question} className="text-sm font-medium">
          {question}
          <input name={`answer${i + 1}`} required autoComplete="off" className="input mt-1 w-full" />
        </label>
      ))}
      <label className="text-sm font-medium">
        New password (at least 10 characters)
        <input name="newPassword" type="password" required minLength={10} autoComplete="new-password" className="input mt-1 w-full" />
      </label>
      <label className="text-sm font-medium">
        Confirm new password
        <input name="confirmNewPassword" type="password" required minLength={10} autoComplete="new-password" className="input mt-1 w-full" />
      </label>
    </ActionForm>
  );
}
