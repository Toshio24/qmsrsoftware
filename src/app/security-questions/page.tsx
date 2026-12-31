import Link from "next/link";
import { redirect } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { requireSignedIn } from "@/lib/auth/session";
import { db } from "@/lib/server/db";
import { QuestionsForm } from "./questions-form";

export default async function SecurityQuestionsPage() {
  const user = await requireSignedIn();
  if (user.forcePasswordReset) redirect("/change-password");
  const current = await db.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { securityQuestion1: true, securityQuestion2: true },
  });

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="fixed right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="panel w-full max-w-md p-6">
        <h1 className="text-lg font-semibold">Security questions</h1>
        <p className="mt-1 text-sm text-muted">
          {user.hasSecurityQuestions
            ? "Saving replaces your current questions and answers."
            : "Before you continue, choose two. If your account is ever locked, answering them lets you back in."}{" "}
          Pick answers a coworker couldn&rsquo;t guess. Capitals don&rsquo;t matter.
        </p>
        <QuestionsForm current={[current.securityQuestion1 ?? "", current.securityQuestion2 ?? ""]} />
        {user.hasSecurityQuestions && (
          <p className="mt-4 flex gap-4 text-sm">
            <Link href="/dashboard" className="link">
              Back to dashboard
            </Link>
            <Link href="/change-password" className="link">
              Change password
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
