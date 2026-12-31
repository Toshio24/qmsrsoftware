import { cn } from "@/lib/utils";

const STYLES: Record<string, { label: string; className: string }> = {
  DRAFT: { label: "Draft", className: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300" },
  IN_REVIEW: { label: "In review", className: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300" },
  PENDING_APPROVAL: { label: "Awaiting approval", className: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-300" },
  APPROVED: { label: "Approved", className: "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-300" },
  EFFECTIVE: { label: "Effective", className: "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-300" },
  REJECTED: { label: "Rejected", className: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-300" },
  PENDING: { label: "Pending", className: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300" },
  CONDITIONAL: { label: "Conditional", className: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300" },
  DISQUALIFIED: { label: "Disqualified", className: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-300" },
  OBSOLETE: { label: "Obsolete", className: "bg-neutral-100 text-muted line-through dark:bg-neutral-800" },
  RETIRED: { label: "Retired", className: "bg-neutral-100 text-muted dark:bg-neutral-800" },
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const style = STYLES[status] ?? STYLES.DRAFT!;
  return <span className={cn("badge", style.className, className)}>{style.label}</span>;
}
