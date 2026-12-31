"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { listSuggestions, resolveSuggestion, settleAll } from "@/lib/editor/suggesting";

const clip = (s: string) => (s.length > 200 ? `${s.slice(0, 200)}…` : s);

export function SuggestionsPanel({
  editor,
  people,
  canResolve,
}: {
  editor: Editor;
  people: Record<string, string>;
  canResolve: boolean;
}) {
  const suggestions = useEditorState({ editor, selector: ({ editor: e }) => listSuggestions(e.state.doc) });
  if (suggestions.length === 0) return null;

  return (
    <section aria-label="Suggestions" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Suggestions ({suggestions.length})</h2>
        {canResolve && suggestions.length > 1 && (
          <span className="flex gap-1">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => settleAll(editor.view, true)}>
              Accept all
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => settleAll(editor.view, false)}>
              Reject all
            </button>
          </span>
        )}
      </div>
      {suggestions.map((s) => (
        <article key={s.id} className="panel flex flex-col gap-1 p-3 text-sm">
          <button
            type="button"
            className="cursor-pointer text-left"
            onClick={() =>
              (editor.view.domAtPos(s.from).node as HTMLElement).scrollIntoView?.({ block: "center", behavior: "smooth" })
            }
          >
            <span className="block text-xs font-semibold">{people[s.authorId] ?? "Unknown user"}</span>
            {s.removed && (
              <span className="block break-words">
                Remove <del className="suggest-deletion">{clip(s.removed)}</del>
              </span>
            )}
            {s.added && (
              <span className="block break-words">
                Add <ins className="suggest-insertion">{clip(s.added)}</ins>
              </span>
            )}
            {s.formatted && !s.added && !s.removed && <span className="block">Change formatting</span>}
          </button>
          {canResolve && (
            <span className="flex gap-1">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => resolveSuggestion(editor.view, s, true)}>
                Accept
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => resolveSuggestion(editor.view, s, false)}>
                Reject
              </button>
            </span>
          )}
        </article>
      ))}
    </section>
  );
}
