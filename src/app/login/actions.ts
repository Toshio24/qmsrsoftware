"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/server/db";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { LOGIN_LOCKOUT_MINUTES } from "@/lib/auth/constants";
import { loginSchema } from "@/lib/validation/auth";
import { lockedMessage, passwordAccepted, passwordRejected, takePasswordAttempt } from "@/lib/server/attempts";
import { writeAuditLog } from "@/lib/server/audit";
import { AuditAction } from "@/generated/prisma/enums";

export type LoginState = { error?: string; lockedUsername?: string };

const GENERIC_ERROR = "Invalid username or password.";

export async function loginAction(
  _prevState: LoginState,
  formData: FormData
): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }
  const { username, password } = parsed.data;

  const user = await db.user.findFirst({
    where: { username: { equals: username.trim(), mode: "insensitive" } },
  });
  if (!user || !user.isActive) {
    await writeAuditLog(db, {
      entityType: "User",
      entityId: user?.id ?? "unknown",
      action: AuditAction.LOGIN_FAILED,
      actor: null,
      actorUsernameOverride: username,
      reasonForChange: user ? "Account inactive" : "Unknown username",
    });
    return { error: GENERIC_ERROR };
  }

  const attempt = await takePasswordAttempt(user.id);
  if (!attempt.allowed) {
    await writeAuditLog(db, {
      entityType: "User",
      entityId: user.id,
      action: AuditAction.LOGIN_FAILED,
      actor: user,
      reasonForChange: "Account locked",
    });
    return { error: lockedMessage(attempt.minutes), lockedUsername: user.username };
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    const locked = await passwordRejected(user.id);
    await writeAuditLog(db, {
      entityType: "User",
      entityId: user.id,
      action: AuditAction.LOGIN_FAILED,
      actor: user,
      reasonForChange: locked ? "Wrong password — account now locked" : "Wrong password",
    });
    return locked
      ? { error: lockedMessage(LOGIN_LOCKOUT_MINUTES), lockedUsername: user.username }
      : { error: GENERIC_ERROR };
  }

  await passwordAccepted(user.id);
  await writeAuditLog(db, {
    entityType: "User",
    entityId: user.id,
    action: AuditAction.LOGIN,
    actor: user,
  });

  await createSession(user.id);

  redirect(user.forcePasswordReset ? "/change-password" : "/dashboard");
}
