import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col items-start justify-center gap-3 p-6">
      <h1 className="page-title">That page doesn’t exist</h1>
      <p className="text-sm text-muted">The address may be mistyped, or the link is out of date.</p>
      <Link href="/dashboard" className="btn btn-primary">
        Go to Home
      </Link>
    </div>
  );
}
