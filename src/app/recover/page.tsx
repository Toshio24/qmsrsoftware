import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { recoverableUser } from "@/lib/server/recovery";
import { SECURITY_QUESTIONS } from "@/lib/domain/securityQuestions";
import { RecoverForm } from "./recover-form";

export default async function RecoverPage({
  searchParams,
}: {
  searchParams: Promise<{ u?: string | string[] }>;
}) {
  const { u } = await searchParams;
  const user = typeof u === "string" ? await recoverableUser(u) : null;

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="fixed right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="panel w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold">Unlock your account</h1>
        {user ? (
          <>
            <p className="mt-1 text-sm text-muted">
              Answer both questions and choose a new password. This is recorded in the audit log.
            </p>
            <RecoverForm
              username={user.username}
              questions={[SECURITY_QUESTIONS[user.securityQuestion1]!, SECURITY_QUESTIONS[user.securityQuestion2]!]}
            />
          </>
        ) : (
          <p className="mt-2 text-sm">
            Security questions can&rsquo;t unlock this account. Ask an administrator to unlock it or set a temporary
            password.
          </p>
        )}
        <Link href="/login" className="link mt-4 inline-block text-sm">
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
