"use client";

import { useActionState, useState } from "react";
import { cn } from "@/lib/utils";
import type { FormState } from "@/app/(shell)/documents/actions";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** A form bound to a server action, with its error and pending state. */
export function ActionForm({
  action,
  submit,
  submitClass = "btn-primary",
  done,
  className,
  children,
}: {
  action: Action;
  submit: string;
  submitClass?: string;
  /** Shown after a successful save, where nothing else on screen would change. */
  done?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const [values, setValues] = useState<[string, string][]>([]);
  // React resets forms after an action; keep what was typed when it fails.
  const [saved, setSaved] = useState(false);
  const [state, formAction, pending] = useActionState(async (prev: FormState, form: FormData) => {
    setSaved(false);
    setValues(
      [...form.entries()].filter((e): e is [string, string] => typeof e[1] === "string" && e[0] !== "password")
    );
    const result = await action(prev, form);
    setSaved(!result?.error);
    return result;
  }, {});

  return (
    <form
      action={formAction}
      onInput={() => setSaved(false)}
      className={cn("flex flex-col gap-3", className)}
      ref={(form) => {
        if (!form || !state.error) return;
        const seen = new Map<string, number>();
        for (const [name, value] of values) {
          const index = seen.get(name) ?? 0;
          seen.set(name, index + 1);
          const fields = form.querySelectorAll<HTMLInputElement>(`[name="${CSS.escape(name)}"]`);
          const field = fields[index];
          if (field?.type === "radio") fields.forEach((f) => (f.checked = f.value === value));
          else if (field && field.type !== "hidden") field.value = value;
        }
      }}
    >
      {children}
      {state.error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={cn("btn self-start", submitClass)}>
        {pending ? "Working…" : submit}
      </button>
      {done && saved && !pending && (
        <p role="status" className="text-sm text-muted">
          {done}
        </p>
      )}
    </form>
  );
}

export function PasswordField({ label = "Your password (electronic signature)" }: { label?: string }) {
  return (
    <label className="text-sm font-medium">
      {label}
      <input name="password" type="password" autoComplete="current-password" required className="input mt-1" />
    </label>
  );
}
