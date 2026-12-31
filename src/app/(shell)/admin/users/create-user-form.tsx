"use client";

import { useActionState } from "react";
import { createUserAction, type CreateUserState } from "./actions";
import { UserRole } from "@/generated/prisma/enums";
import { ROLE_LABELS } from "@/lib/domain/roles";

const initialState: CreateUserState = {};

export function CreateUserForm() {
  const [state, formAction, pending] = useActionState(createUserAction, initialState);

  return (
    <form
      action={formAction}
      // Keeps the other fields when a username is refused.
      onReset={(e) => e.preventDefault()}
      key={state.success ? "reset" : "form"}
      className="grid max-w-3xl grid-cols-1 gap-3 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2 dark:border-neutral-800"
    >
      <div>
        <label htmlFor="username" className="text-sm font-medium">
          Username
        </label>
        <input
          id="username"
          name="username"
          required
          className="input mt-1 w-full"
        />
      </div>
      <div>
        <label htmlFor="fullName" className="text-sm font-medium">
          Full name
        </label>
        <input
          id="fullName"
          name="fullName"
          required
          className="input mt-1 w-full"
        />
      </div>
      <div>
        <label htmlFor="email" className="text-sm font-medium">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          className="input mt-1 w-full"
        />
      </div>
      <div>
        <label htmlFor="role" className="text-sm font-medium">
          Role
        </label>
        <select
          id="role"
          name="role"
          required
          defaultValue={UserRole.AUTHOR}
          className="input mt-1 w-full"
        >
          {Object.values(UserRole).map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label htmlFor="temporaryPassword" className="text-sm font-medium">
          Temporary password
        </label>
        <input
          id="temporaryPassword"
          name="temporaryPassword"
          type="text"
          required
          minLength={10}
          placeholder="Share this with the user out of band"
          className="input mt-1 w-full"
        />
        <p className="mt-1 text-xs text-muted">
          The user will be forced to change this on first login.
        </p>
      </div>

      {state.error && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{state.error}</p>}
      {state.success && (
        <p className="text-sm text-green-700 dark:text-green-400 sm:col-span-2">User created.</p>
      )}

      <div className="sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-primary"
        >
          {pending ? "Creating…" : "Create user"}
        </button>
      </div>
    </form>
  );
}
