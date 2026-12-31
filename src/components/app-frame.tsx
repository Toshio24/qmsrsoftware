"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Sidebar + content. The sidebar becomes a drawer on narrow screens. */
export function AppFrame({ sidebar, children }: { sidebar: React.ReactNode; children: React.ReactNode }) {
  const pathname = usePathname();
  const [openFor, setOpenFor] = useState<string | null>(null);
  // Navigating closes the drawer without an effect.
  const open = openFor === pathname;

  return (
    <div className="min-h-screen lg:flex">
      <div className="no-print sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-panel px-3 py-2 lg:hidden">
        <button type="button" className="btn btn-ghost" onClick={() => setOpenFor(pathname)} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <span className="text-sm font-semibold">Quality System</span>
      </div>
      {open && (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setOpenFor(null)}
        />
      )}
      <aside
        className={cn(
          "no-print fixed inset-y-0 left-0 z-50 flex w-60 shrink-0 flex-col border-r border-line bg-panel lg:sticky lg:top-0 lg:h-screen",
          open ? "flex" : "hidden lg:flex"
        )}
      >
        {open && (
          <button
            type="button"
            className="btn btn-ghost absolute right-2 top-2 lg:hidden"
            onClick={() => setOpenFor(null)}
            aria-label="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        {sidebar}
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:px-8">{children}</main>
    </div>
  );
}
