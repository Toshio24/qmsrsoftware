"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/auth/constants";
import { lockedMessage, passwordAccepted, passwordRejected, takePasswordAttempt } from "@/lib/server/attempts";
import { db } from "@/lib/server/db";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { requireSignedIn } from "@/lib/auth/session";
import { changePasswordSchema } from "@/lib/validation/auth";
import { writeAuditLog } from "@/lib/server/audit";
import { AuditAction } from "@/generated/prisma/enums";

export type ChangePasswordState = { error?: string };

export async function changePasswordAction(
  _prevState: ChangePasswordState,
  formData: FormData
): Promise<ChangePasswordState> {
  const sessionUser = await requireSignedIn();

  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmNewPassword: formData.get("confirmNewPassword"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const user = await db.user.findUniqueOrThrow({ where: { id: sessionUser.id } });
  const attempt = await takePasswordAttempt(user.id);
  if (!attempt.allowed) return { error: lockedMessage(attempt.minutes) };
  if (!(await verifyPassword(user.passwordHash, parsed.data.currentPassword))) {
    await passwordRejected(user.id);
    return { error: "Current password is incorrect." };
  }
  await passwordAccepted(user.id);
  const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value ?? "";

  const passwordHash = await hashPassword(parsed.data.newPassword);
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash, forcePasswordReset: false },
    });
    // Anyone else signed in as this person has to use the new password.
    await tx.session.deleteMany({ where: { userId: user.id, id: { not: sessionId } } });
    await writeAuditLog(tx, {
      entityType: "User",
      entityId: user.id,
      action: AuditAction.PASSWORD_CHANGE,
      actor: sessionUser,
    });
  });

  redirect("/dashboard");
}
