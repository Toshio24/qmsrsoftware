"use client";

import Image from "next/image";
import Link from "next/link";
import { useActionState } from "react";
import { loginAction, type LoginState } from "./actions";
import { ThemeToggle } from "@/components/theme-toggle";

const initialState: LoginState = {};

export default function LoginPage() {
  const [state, formAction, pending] = useActionState(loginAction, initialState);

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="fixed right-4 top-4">
        <ThemeToggle />
      </div>
      <form
        action={formAction}
        className="w-full max-w-sm rounded-lg border border-neutral-200 p-6 dark:border-neutral-800"
      >
        <div className="flex items-center gap-2">
          <Image src="/logo.png" alt="" width={28} height={28} />
          <h1 className="text-lg font-semibold">Quality Management System Portal</h1>
        </div>
        <p className="mt-1 text-sm text-muted">Sign in to continue.</p>

        <div className="mt-4 flex flex-col gap-3">
          <div>
            <label htmlFor="username" className="text-sm font-medium">
              Username
            </label>
            <input
              id="username"
              name="username"
              autoComplete="username"
              defaultValue={state.lockedUsername}
              required
              className="input mt-1 w-full"
            />
          </div>
          <div>
            <label htmlFor="password" className="text-sm font-medium">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="input mt-1 w-full"
            />
          </div>

          {state.error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {state.error}
            </p>
          )}
          {state.lockedUsername && (
            <Link href={`/recover?u=${encodeURIComponent(state.lockedUsername)}`} className="btn btn-secondary">
              Unlock with your security questions
            </Link>
          )}

          <button
            type="submit"
            disabled={pending}
            className="btn btn-primary mt-2"
          >
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </div>
      </form>
    </div>
  );
}
