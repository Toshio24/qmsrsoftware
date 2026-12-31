import { UserRole } from "@/generated/prisma/enums";

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Administrator",
  QA: "Quality",
  AUTHOR: "Author",
  APPROVER: "Approver",
  AUDITOR_READONLY: "Auditor (read only)",
};

export const canEdit = (role: UserRole) => role !== UserRole.AUDITOR_READONLY;
export const canApprove = (role: UserRole) =>
  role === UserRole.APPROVER || role === UserRole.QA || role === UserRole.ADMIN;
export const canManageQuality = (role: UserRole) => role === UserRole.QA || role === UserRole.ADMIN;

export const REVIEW_FUNCTIONS = [
  "Engineering",
  "Quality",
  "Regulatory",
  "Clinical",
  "Manufacturing",
  "Software",
  "Management",
] as const;

export const AUDIT_ROLES: UserRole[] = [UserRole.ADMIN, UserRole.QA, UserRole.AUDITOR_READONLY];
