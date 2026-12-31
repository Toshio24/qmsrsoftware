"use client";

import Link from "next/link";

export default function ErrorPage({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col items-start justify-center gap-3 p-6">
      <h1 className="page-title">Something went wrong</h1>
      <p className="text-sm text-muted">
        Nothing you had already saved is lost. Try again, and if it keeps happening, tell an administrator
        {error.digest ? ` the code ${error.digest}` : ""}.
      </p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" onClick={unstable_retry}>
          Try again
        </button>
        <Link href="/dashboard" className="btn btn-secondary">
          Go to Home
        </Link>
      </div>
    </div>
  );
}
