import "server-only";
import { db } from "@/lib/server/db";
import { RECOVERY_ATTEMPT_LIMIT } from "@/lib/domain/securityQuestions";

/**
 * The account with this username, if it is locked and may answer its way back
 * in. Unknown, inactive and ineligible accounts all look the same: null.
 */
export async function recoverableUser(username: string) {
  const user = await db.user.findFirst({
    where: {
      username: { equals: username.trim(), mode: "insensitive" },
      isActive: true,
      lockedUntil: { not: null },
      recoveryAttempts: { lt: RECOVERY_ATTEMPT_LIMIT },
    },
  });
  if (!user?.securityQuestion1 || !user.securityAnswer1Hash || !user.securityQuestion2 || !user.securityAnswer2Hash) {
    return null;
  }
  return {
    ...user,
    securityQuestion1: user.securityQuestion1,
    securityAnswer1Hash: user.securityAnswer1Hash,
    securityQuestion2: user.securityQuestion2,
    securityAnswer2Hash: user.securityAnswer2Hash,
  };
}
