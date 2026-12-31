"use client";

import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { renameDocumentAction } from "@/app/(shell)/documents/actions";

export function TitleEditor({ documentId, title }: { documentId: string; title: string }) {
  const [value, setValue] = useState(title);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const save = async () => {
    if (value.trim() === title) return;
    const result = await renameDocumentAction(documentId, value);
    setError(result.error);
    if (result.error) setValue(title);
  };
  return (
    <div>
      <div className="flex items-center gap-1">
      <input
        ref={input}
        aria-label="Document title"
        maxLength={200}
        className="page-title min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 -ml-1 hover:border-line focus:border-accent-600"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setValue(title);
        }}
      />
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => input.current?.select()}>
        <Pencil className="h-3.5 w-3.5" />
        Rename
      </button>
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
