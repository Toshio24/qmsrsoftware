"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { navSections, type NavItem } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { UserRole } from "@/generated/prisma/enums";

export function SidebarNav({ role, actionCount }: { role: UserRole; actionCount: number }) {
  const pathname = usePathname();
  // The most specific matching link wins ("/matrix/gaps" over "/matrix").
  const activeHref = navSections
    .flatMap((s) => s.items.flatMap((i) => [i.href, ...(i.also ?? [])].map((path) => ({ path, href: i.href }))))
    .filter(({ path }) => pathname === path || pathname.startsWith(`${path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0]?.href;

  const renderItems = (items: NavItem[]) => (
    <ul className="flex flex-col gap-px">
      {items.map((item) => {
        const active = item.href === activeHref;
        const Icon = item.icon;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
                active
                  ? "bg-accent-100 font-medium text-accent-700 dark:bg-accent-700/25 dark:text-accent-100"
                  : "text-neutral-700 hover:bg-neutral-200/60 dark:text-neutral-300 dark:hover:bg-neutral-800"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="min-w-0 leading-snug">{item.label}</span>
              {item.href === "/dashboard" && actionCount > 0 && (
                <span
                  className="ml-auto rounded-full bg-accent-600 px-1.5 text-xs font-semibold text-white"
                  aria-label={`${actionCount} waiting on you`}
                >
                  {actionCount}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <nav className="flex flex-col gap-4 p-3">
      {navSections.map((section) => {
        const items = section.items.filter((item) => !item.roles || item.roles.includes(role));
        if (items.length === 0) return null;
        if (!section.title) return <div key="main">{renderItems(items)}</div>;
        const heading = "px-2 py-1 text-xs font-semibold text-muted";
        if (!section.collapsible) {
          return (
            <div key={section.title}>
              <p className={heading}>{section.title}</p>
              {renderItems(items)}
            </div>
          );
        }
        const containsActive = items.some((i) => i.href === activeHref);
        return (
          <details key={`${section.title}-${containsActive}`} open={containsActive || undefined} className="group">
            <summary className={cn(heading, "flex cursor-pointer list-none items-center justify-between")}>
              {section.title}
              <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
            </summary>
            {renderItems(items)}
          </details>
        );
      })}
    </nav>
  );
}
