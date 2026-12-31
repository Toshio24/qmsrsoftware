import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SidebarNav } from "@/components/sidebar-nav";
import { LogoutButton } from "@/components/logout-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { ProductSwitcher } from "@/components/product-switcher";
import { AppFrame } from "@/components/app-frame";
import { CommandSearch } from "@/components/command-search";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProductId, listProducts } from "@/lib/auth/currentProduct";
import { countMyActions } from "@/lib/server/documents/repository";
import { ROLE_LABELS } from "@/lib/domain/roles";

export default async function ShellLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await requireUser();
  if (user.forcePasswordReset) redirect("/change-password");

  const [products, currentProductId, actionCount] = await Promise.all([
    listProducts(),
    getCurrentProductId(),
    countMyActions(user.id),
  ]);

  const sidebar = (
    <>
      <div className="flex shrink-0 flex-col gap-3 border-b border-line p-3">
        <div className="flex items-center gap-2 px-1">
          <Image src="/logo.png" alt="" width={22} height={22} />
          <p className="font-semibold tracking-tight">Quality System</p>
        </div>
        <ProductSwitcher products={products} currentProductId={currentProductId} />
        <CommandSearch />
      </div>
      <div className="flex-1 overflow-y-auto">
        <SidebarNav role={user.role} actionCount={actionCount} />
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-line p-3">
        <Link href="/security-questions" title="Password and security questions" className="min-w-0 flex-1 rounded hover:underline">
          <p className="truncate text-sm font-medium">{user.fullName}</p>
          <p className="truncate text-xs text-muted">{ROLE_LABELS[user.role]}</p>
        </Link>
        <ThemeToggle />
        <LogoutButton />
      </div>
    </>
  );

  return <AppFrame sidebar={sidebar}>{children}</AppFrame>;
}
