"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { searchAction, type SearchHit } from "@/app/(shell)/search-action";
import { cn } from "@/lib/utils";

/** ⌘K / Ctrl+K: jump to any document or record by number or title. */
export function CommandSearch() {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [selected, setSelected] = useState(0);

  const open = useCallback(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.select();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The editor uses ⌘K for links, so only take it outside editable text.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !e.defaultPrevented) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const search = async (value: string) => {
    setQuery(value);
    const id = ++request.current;
    const result = value.trim() ? await searchAction(value) : [];
    if (id === request.current) {
      setHits(result);
      setSelected(0);
    }
  };

  const go = (hit: SearchHit) => {
    dialog.current?.close();
    router.push(hit.href);
  };

  return (
    <>
      <button type="button" onClick={open} className="btn btn-secondary w-full justify-start font-normal text-muted">
        <Search className="h-4 w-4" />
        Search
        <kbd className="ml-auto font-sans text-xs">⌘K</kbd>
      </button>
      <dialog
        ref={dialog}
        className="panel mx-auto mt-[12vh] w-[min(36rem,92vw)] p-0 text-foreground shadow-xl backdrop:bg-black/40"
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      >
        <input
          className="w-full border-b border-line bg-transparent px-4 py-3 text-sm outline-none"
          placeholder="Document number, record ID or title"
          aria-label="Search documents and records"
          value={query}
          onChange={(e) => void search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelected((s) => Math.min(s + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelected((s) => Math.max(s - 1, 0));
            } else if (e.key === "Enter" && hits[selected]) {
              go(hits[selected]);
            }
          }}
        />
        <ul className="max-h-[50vh] overflow-y-auto p-1">
          {hits.map((hit, i) => (
            <li key={hit.href}>
              <button
                type="button"
                onClick={() => go(hit)}
                onMouseEnter={() => setSelected(i)}
                className={cn(
                  "flex w-full items-baseline gap-3 rounded-md px-3 py-2 text-left text-sm",
                  i === selected && "bg-accent-100 dark:bg-accent-700/30"
                )}
              >
                <span className="shrink-0 font-mono text-xs text-muted">{hit.code}</span>
                <span className="truncate">{hit.title}</span>
                <span className="ml-auto shrink-0 text-xs text-muted">{hit.kind}</span>
              </button>
            </li>
          ))}
          {query.trim() && hits.length === 0 && <li className="px-3 py-4 text-sm text-muted">No matches.</li>}
        </ul>
      </dialog>
    </>
  );
}
