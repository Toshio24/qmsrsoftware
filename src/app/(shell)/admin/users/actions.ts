"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { hashPassword } from "@/lib/auth/password";
import { requireRole } from "@/lib/auth/session";
import { createUserSchema } from "@/lib/validation/user";
import { UserRole, AuditAction } from "@/generated/prisma/enums";
import { writeAuditLog } from "@/lib/server/audit";

export type CreateUserState = { error?: string; success?: boolean };

export async function createUserAction(
  _prevState: CreateUserState,
  formData: FormData
): Promise<CreateUserState> {
  const admin = await requireRole([UserRole.ADMIN]);

  const parsed = createUserSchema.safeParse({
    username: formData.get("username"),
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    role: formData.get("role"),
    temporaryPassword: formData.get("temporaryPassword"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const existing = await db.user.findFirst({
    where: {
      OR: [
        { username: { equals: parsed.data.username, mode: "insensitive" } },
        { email: { equals: parsed.data.email, mode: "insensitive" } },
      ],
    },
  });
  if (existing) return { error: "Username or email already in use." };

  const passwordHash = await hashPassword(parsed.data.temporaryPassword);
  try {
    await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          username: parsed.data.username,
          fullName: parsed.data.fullName,
          email: parsed.data.email,
          role: parsed.data.role,
          passwordHash,
          forcePasswordReset: true,
        },
      });
      await writeAuditLog(tx, {
        entityType: "User",
        entityId: created.id,
        action: AuditAction.CREATE,
        actor: admin,
        afterState: { username: created.username, role: created.role },
      });
    });
  } catch (err) {
    // Two people adding the same account at the same moment.
    if ((err as { code?: string }).code === "P2002") return { error: "Username or email already in use." };
    throw err;
  }

  revalidatePath("/admin/users");
  return { success: true };
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/**
 * Admin changes run one at a time, and only for someone who is still an
 * administrator, so two admins can't disable each other at the same moment.
 */
async function keepAnAdministrator(tx: Tx, actingId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('administrators'))`;
  await tx.user.findFirstOrThrow({ where: { id: actingId, isActive: true, role: UserRole.ADMIN } });
}

export async function toggleUserActiveAction(formData: FormData) {
  const admin = await requireRole([UserRole.ADMIN]);
  const userId = formData.get("userId") as string;
  // Never your own account, so there is always an administrator left.
  if (userId === admin.id) return;

  await db.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    await keepAnAdministrator(tx, admin.id);
    await tx.user.update({ where: { id: userId }, data: { isActive: !user.isActive } });
    // Turning an account off ends its sessions for good.
    if (user.isActive) await tx.session.deleteMany({ where: { userId } });
    await writeAuditLog(tx, {
      entityType: "User",
      entityId: userId,
      action: AuditAction.UPDATE,
      actor: admin,
      beforeState: { isActive: user.isActive },
      afterState: { isActive: !user.isActive },
    });
  });

  revalidatePath("/admin/users");
}

export async function updateUserRoleAction(formData: FormData) {
  const admin = await requireRole([UserRole.ADMIN]);
  const userId = formData.get("userId") as string;
  const role = formData.get("role") as string;
  if (!Object.values(UserRole).includes(role as UserRole) || userId === admin.id) return;

  await db.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    await keepAnAdministrator(tx, admin.id);
    await tx.user.update({ where: { id: userId }, data: { role: role as UserRole } });
    await writeAuditLog(tx, {
      entityType: "User",
      entityId: userId,
      action: AuditAction.USER_ROLE_CHANGE,
      actor: admin,
      beforeState: { role: user.role },
      afterState: { role },
    });
  });

  revalidatePath("/admin/users");
}

export type ResetPasswordState = { error?: string; success?: boolean };

/** Sets a temporary password, which must be changed at the next sign-in. */
export async function resetPasswordAction(
  _prevState: ResetPasswordState,
  formData: FormData
): Promise<ResetPasswordState> {
  const admin = await requireRole([UserRole.ADMIN]);
  const userId = formData.get("userId") as string;
  const parsed = createUserSchema.shape.temporaryPassword.safeParse(formData.get("temporaryPassword"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid password." };
  if (userId === admin.id) return { error: "Change your own password from the change password page." };

  const passwordHash = await hashPassword(parsed.data);
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash, forcePasswordReset: true, failedLoginCount: 0, lockedUntil: null, recoveryAttempts: 0 },
    });
    await tx.session.deleteMany({ where: { userId } });
    await writeAuditLog(tx, {
      entityType: "User",
      entityId: userId,
      action: AuditAction.PASSWORD_CHANGE,
      actor: admin,
      afterState: { forcePasswordReset: true },
      reasonForChange: "Administrator set a temporary password",
    });
  });

  revalidatePath("/admin/users");
  return { success: true };
}

export type DeleteUserState = { error?: string };

export async function deleteUserAction(
  _prevState: DeleteUserState,
  formData: FormData
): Promise<DeleteUserState> {
  const admin = await requireRole([UserRole.ADMIN]);
  const userId = formData.get("userId") as string;

  if (userId === admin.id) {
    return { error: "You can't delete your own account." };
  }

  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.isActive) {
    return { error: "Deactivate this user before deleting them." };
  }

  try {
    await db.$transaction(async (tx) => {
      await writeAuditLog(tx, {
        entityType: "User",
        entityId: userId,
        action: AuditAction.DELETE,
        actor: admin,
        beforeState: { username: user.username, role: user.role },
        reasonForChange: "Admin deleted deactivated user",
      });
      await tx.session.deleteMany({ where: { userId } });
      await tx.user.delete({ where: { id: userId } });
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "P2003") {
      return {
        error:
          "This user has trace items, signatures, links, or other activity on record and can't be permanently deleted — that history has to stay traceable. Leave them deactivated instead.",
      };
    }
    throw err;
  }

  revalidatePath("/admin/users");
  return {};
}

export async function unlockAccountAction(formData: FormData) {
  const admin = await requireRole([UserRole.ADMIN]);
  const userId = formData.get("userId") as string;

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { lockedUntil: null, failedLoginCount: 0, recoveryAttempts: 0 },
    });
    await writeAuditLog(tx, {
      entityType: "User",
      entityId: userId,
      action: AuditAction.UPDATE,
      actor: admin,
      afterState: { lockedUntil: null, failedLoginCount: 0 },
      reasonForChange: "Admin unlocked account",
    });
  });

  revalidatePath("/admin/users");
}

/** For forgotten or exposed answers: they choose new ones at their next page. */
export async function resetSecurityQuestionsAction(formData: FormData) {
  const admin = await requireRole([UserRole.ADMIN]);
  const userId = formData.get("userId") as string;
  if (userId === admin.id) return;

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        securityQuestion1: null,
        securityAnswer1Hash: null,
        securityQuestion2: null,
        securityAnswer2Hash: null,
        recoveryAttempts: 0,
      },
    });
    await writeAuditLog(tx, {
      entityType: "User",
      entityId: userId,
      action: AuditAction.UPDATE,
      actor: admin,
      reasonForChange: "Administrator cleared security questions",
    });
  });

  revalidatePath("/admin/users");
}
