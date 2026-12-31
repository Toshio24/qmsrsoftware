import "server-only";
import { db } from "@/lib/server/db";
import { verifyPassword } from "@/lib/auth/password";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { AuditAction } from "@/generated/prisma/enums";
import { lockedMessage, passwordAccepted, passwordRejected, takePasswordAttempt } from "@/lib/server/attempts";

export type Result = { success: true } | { success: false; error: string };

/**
 * Re-checks the signer's password at the moment of signing (21 CFR 11.200).
 * Wrong attempts are recorded and lock the account like failed logins
 * (11.300(d)), so a signature prompt can't be used to guess passwords.
 */
export async function verifySigner(actor: Actor, password: string): Promise<Result> {
  const user = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
  if (!user.isActive) return { success: false, error: "This account is deactivated." };
  const attempt = await takePasswordAttempt(user.id);
  if (!attempt.allowed) return { success: false, error: lockedMessage(attempt.minutes) };
  if (password && (await verifyPassword(user.passwordHash, password))) {
    await passwordAccepted(user.id);
    return { success: true };
  }

  const locked = await passwordRejected(user.id);
  await writeAuditLog(db, {
    entityType: "User",
    entityId: user.id,
    action: AuditAction.SIGNATURE_FAILED,
    actor,
    reasonForChange: locked ? "Wrong signing password; account locked" : "Wrong signing password",
  });
  return { success: false, error: "Incorrect password." };
}
