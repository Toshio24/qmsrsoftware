import Link from "next/link";
import { db } from "@/lib/server/db";
import { requireRole } from "@/lib/auth/session";
import { UserRole } from "@/generated/prisma/enums";
import { CreateUserForm } from "./create-user-form";
import { RoleSelectForm } from "./role-select-form";
import { DeleteUserForm } from "./delete-user-form";
import { ResetPasswordForm } from "./reset-password-form";
import {
  toggleUserActiveAction,
  unlockAccountAction,
  resetSecurityQuestionsAction,
} from "./actions";
import { ConfirmButton } from "@/components/confirm-button";
import { formatDate, formatDateTime } from "@/lib/domain/format";
import { RECOVERY_ATTEMPT_LIMIT } from "@/lib/domain/securityQuestions";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ showDeactivated?: string }>;
}) {
  const currentUser = await requireRole([UserRole.ADMIN]);
  const { showDeactivated: showDeactivatedParam } = await searchParams;
  const showDeactivated = showDeactivatedParam === "1";

  const allUsers = await db.user.findMany({ orderBy: { createdAt: "asc" } });
  const deactivatedCount = allUsers.filter((u) => !u.isActive).length;
  const users = showDeactivated ? allUsers : allUsers.filter((u) => u.isActive);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Users</h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
          Create accounts, assign roles, reset forgotten passwords and unlock accounts
          after too many failed logins.
        </p>
      </div>

      <CreateUserForm />

      {deactivatedCount > 0 && (
        <div>
          <Link
            href={showDeactivated ? "/admin/users" : "/admin/users?showDeactivated=1"}
            className="text-sm text-neutral-600 underline-offset-2 hover:underline dark:text-neutral-400"
          >
            {showDeactivated
              ? "Hide deactivated users"
              : `Show deactivated users (${deactivatedCount})`}
          </Link>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-neutral-200 bg-neutral-50 text-xs uppercase text-muted dark:border-neutral-800 dark:bg-neutral-900">
            <tr>
              <th className="px-3 py-2">Username</th>
              <th className="px-3 py-2">Full name</th>
              <th className="px-3 py-2">Email</th>
              <th className="px-3 py-2">Role</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const isLocked = !!user.lockedUntil && user.lockedUntil > new Date();
              const hasQuestions = !!user.securityAnswer1Hash;
              const questionsBlocked = user.recoveryAttempts >= RECOVERY_ATTEMPT_LIMIT;
              return (
                <tr
                  key={user.id}
                  className="border-b border-neutral-100 last:border-0 dark:border-neutral-900"
                >
                  <td className="px-3 py-2 font-medium">{user.username}</td>
                  <td className="px-3 py-2">{user.fullName}</td>
                  <td className="px-3 py-2 text-muted">{user.email}</td>
                  <td className="px-3 py-2">
                    <RoleSelectForm
                      userId={user.id}
                      currentRole={user.role}
                      disabled={user.id === currentUser.id}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-col gap-0.5">
                      <span
                        className={
                          user.isActive
                            ? "text-xs text-green-700 dark:text-green-400"
                            : "text-xs text-muted"
                        }
                      >
                        {user.isActive ? "Active" : "Deactivated"}
                      </span>
                      {isLocked && (
                        <span className="whitespace-nowrap text-xs font-medium text-red-700 dark:text-red-400">
                          Locked until {formatDateTime(user.lockedUntil!)}
                        </span>
                      )}
                      {questionsBlocked && (
                        <span className="text-xs text-red-700 dark:text-red-400">Security answers failed too often</span>
                      )}
                      {!hasQuestions && <span className="text-xs text-muted">No security questions yet</span>}
                      {user.recoveredAt && (
                        <span className="text-xs text-muted">
                          Used security questions {formatDate(user.recoveredAt)}
                        </span>
                      )}
                      {user.forcePasswordReset && (
                        <span className="text-xs text-amber-700 dark:text-amber-400">
                          Password reset pending
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex min-w-60 flex-wrap items-center gap-1">
                      <form action={toggleUserActiveAction}>
                        <input type="hidden" name="userId" value={user.id} />
                        <button
                          type="submit"
                          disabled={user.id === currentUser.id}
                          className="btn btn-ghost btn-sm"
                        >
                          {user.isActive ? "Deactivate" : "Reactivate"}
                        </button>
                      </form>
                      {user.id !== currentUser.id && <ResetPasswordForm userId={user.id} username={user.username} />}
                      {hasQuestions && user.id !== currentUser.id && (
                        <form action={resetSecurityQuestionsAction}>
                          <input type="hidden" name="userId" value={user.id} />
                          <ConfirmButton
                            message={`Clear ${user.fullName}'s security questions? They will choose new ones next time.`}
                            className="btn btn-ghost btn-sm"
                          >
                            Reset questions
                          </ConfirmButton>
                        </form>
                      )}
                      {(isLocked || questionsBlocked) && (
                        <form action={unlockAccountAction}>
                          <input type="hidden" name="userId" value={user.id} />
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                          >
                            Unlock
                          </button>
                        </form>
                      )}
                      {!user.isActive && (
                        <DeleteUserForm userId={user.id} username={user.username} />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
