import "server-only";
import { db } from "@/lib/server/db";
import { LOGIN_LOCKOUT_MINUTES, LOGIN_LOCKOUT_THRESHOLD } from "@/lib/auth/constants";

const lockUntil = () => new Date(Date.now() + LOGIN_LOCKOUT_MINUTES * 60_000);

/**
 * Counts a password attempt before the password is looked at, so guesses sent
 * all at once can't each see "no failures yet". Call passwordAccepted or
 * passwordRejected with the outcome when it is allowed.
 */
export async function takePasswordAttempt(userId: string): Promise<{ allowed: true } | { allowed: false; minutes: number }> {
  // An expired lock starts a fresh set of tries.
  await db.user.updateMany({
    where: { id: userId, lockedUntil: { lte: new Date() } },
    data: { failedLoginCount: 0, lockedUntil: null },
  });
  const user = await db.user.update({
    where: { id: userId },
    data: { failedLoginCount: { increment: 1 } },
    select: { failedLoginCount: true, lockedUntil: true },
  });
  if (!user.lockedUntil && user.failedLoginCount <= LOGIN_LOCKOUT_THRESHOLD) return { allowed: true };

  const until = user.lockedUntil ?? lockUntil();
  if (!user.lockedUntil) await db.user.update({ where: { id: userId }, data: { lockedUntil: until } });
  return { allowed: false, minutes: Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000)) };
}

export async function passwordAccepted(userId: string): Promise<void> {
  await db.user.update({ where: { id: userId }, data: { failedLoginCount: 0, lockedUntil: null, recoveryAttempts: 0 } });
}

/** Locks the account if that was the last try. Returns whether it did. */
export async function passwordRejected(userId: string): Promise<boolean> {
  const { count } = await db.user.updateMany({
    where: { id: userId, failedLoginCount: { gte: LOGIN_LOCKOUT_THRESHOLD } },
    data: { lockedUntil: lockUntil() },
  });
  return count > 0;
}

export const lockedMessage = (minutes: number) =>
  `Account locked after too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or ask an administrator to unlock the account.`;
