"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { checkpointAction } from "@/app/(shell)/documents/actions";

export function NameVersion({ documentId, updateId }: { documentId: string; updateId: string }) {
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const router = useRouter();

  if (name === null) {
    return (
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setName("")}>
        Name this version
      </button>
    );
  }
  const save = () =>
    start(async () => {
      const result = await checkpointAction(documentId, updateId, name);
      setError(result.error);
      if (!result.error) {
        setName(null);
        router.refresh();
      }
    });
  return (
    <span className="flex items-center gap-1">
      <input
        autoFocus
        aria-label="Version name"
        className="input w-48"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && save()}
      />
      <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={save}>
        Save
      </button>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </span>
  );
}
