"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/server/db";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/server/audit";
import { recoverableUser } from "@/lib/server/recovery";
import { newPasswordSchema } from "@/lib/validation/auth";
import { normalizeAnswer, RECOVERY_ATTEMPT_LIMIT } from "@/lib/domain/securityQuestions";
import { AuditAction } from "@/generated/prisma/enums";

export type RecoverState = { error?: string };

const UNAVAILABLE = "Security questions can't unlock this account. Ask an administrator to unlock it.";

export async function recoverAction(username: string, _prev: RecoverState, form: FormData): Promise<RecoverState> {
  const user = await recoverableUser(username);
  if (!user) return { error: UNAVAILABLE };

  // Checked first, so a mistyped new password doesn't use up a try.
  const password = newPasswordSchema.safeParse({
    newPassword: form.get("newPassword"),
    confirmNewPassword: form.get("confirmNewPassword"),
  });
  if (!password.success) return { error: password.error.issues[0]?.message ?? "Invalid password." };

  // The try is counted before the answers are looked at, so answers sent all
  // at once can't get round the limit.
  const { count } = await db.user.updateMany({
    where: { id: user.id, recoveryAttempts: { lt: RECOVERY_ATTEMPT_LIMIT } },
    data: { recoveryAttempts: { increment: 1 } },
  });
  if (count === 0) return { error: UNAVAILABLE };

  const [first, second] = await Promise.all([
    verifyPassword(user.securityAnswer1Hash, normalizeAnswer(String(form.get("answer1") ?? ""))),
    verifyPassword(user.securityAnswer2Hash, normalizeAnswer(String(form.get("answer2") ?? ""))),
  ]);
  if (!first || !second) {
    const { recoveryAttempts } = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    const left = Math.max(RECOVERY_ATTEMPT_LIMIT - recoveryAttempts, 0);
    await writeAuditLog(db, {
      entityType: "User",
      entityId: user.id,
      action: AuditAction.LOGIN_FAILED,
      actor: user,
      reasonForChange: left ? "Wrong security answers" : "Wrong security answers; questions now blocked",
    });
    // Which answer was wrong is not said.
    return { error: left ? `Those answers don't match. ${left} ${left === 1 ? "try" : "tries"} left.` : UNAVAILABLE };
  }

  const passwordHash = await hashPassword(password.data.newPassword);
  const done = await db.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id: user.id, isActive: true, lockedUntil: { not: null } },
      data: {
        passwordHash,
        forcePasswordReset: false,
        failedLoginCount: 0,
        lockedUntil: null,
        recoveryAttempts: 0,
        recoveredAt: new Date(),
      },
    });
    if (updated.count === 0) return false;
    await tx.session.deleteMany({ where: { userId: user.id } });
    await writeAuditLog(tx, {
      entityType: "User",
      entityId: user.id,
      action: AuditAction.PASSWORD_CHANGE,
      actor: user,
      reasonForChange: "Account unlocked and password reset by answering security questions",
    });
    return true;
  });
  if (!done) return { error: UNAVAILABLE };

  await createSession(user.id);
  redirect("/dashboard");
}
