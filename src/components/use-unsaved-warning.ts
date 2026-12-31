"use client";

import { useEffect } from "react";

/** Asks before typed-but-unsaved work is thrown away, by closing the tab or following a link. */
export function useUnsavedWarning(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const beforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    // Links inside the app don't unload the page, so they are caught on their
    // way down, before the router sees them.
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element).closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.isContentEditable) return;
      if (link.origin !== location.origin || link.href.split("#")[0] === location.href.split("#")[0]) return;
      if (window.confirm("Leave this page? What you have typed hasn't been saved.")) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", click, true);
    };
  }, [unsaved]);
}
