"use client";

import { UserRole } from "@/generated/prisma/enums";
import { updateUserRoleAction } from "./actions";
import { ROLE_LABELS } from "@/lib/domain/roles";

export function RoleSelectForm({
  userId,
  currentRole,
  disabled,
}: {
  userId: string;
  currentRole: UserRole;
  disabled?: boolean;
}) {
  return (
    <form action={updateUserRoleAction}>
      <input type="hidden" name="userId" value={userId} />
      <select
        key={currentRole}
        name="role"
        defaultValue={currentRole}
        disabled={disabled}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        aria-label="Role"
        className="input min-w-44"
      >
        {Object.values(UserRole).map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </select>
    </form>
  );
}
