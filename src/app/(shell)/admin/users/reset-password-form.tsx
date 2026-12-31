"use client";

import { useActionState } from "react";
import { resetPasswordAction } from "./actions";

export function ResetPasswordForm({ userId, username }: { userId: string; username: string }) {
  const [state, action, pending] = useActionState(resetPasswordAction, {});
  return (
    <details>
      <summary className="btn btn-ghost btn-sm">Reset password</summary>
      <form action={action} className="mt-1 flex w-52 flex-col gap-1">
        <input type="hidden" name="userId" value={userId} />
        <input
          name="temporaryPassword"
          required
          autoComplete="off"
          aria-label={`Temporary password for ${username}`}
          placeholder="Temporary password"
          className="input"
        />
        <button type="submit" disabled={pending} className="btn btn-secondary btn-sm self-start">
          Set password
        </button>
        {state.error && <p className="text-xs text-red-700 dark:text-red-400">{state.error}</p>}
        {state.success && <p className="text-xs">Done. They must change it when they next sign in.</p>}
      </form>
    </details>
  );
}
