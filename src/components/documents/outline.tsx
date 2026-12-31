"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { cn } from "@/lib/utils";

export function Outline({ editor }: { editor: Editor }) {
  const headings = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const list: { level: number; text: string; pos: number }[] = [];
      e.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading") list.push({ level: node.attrs.level, text: node.textContent, pos });
      });
      return list;
    },
  });

  return (
    <nav aria-label="Document outline">
      <p className="mb-1 text-xs font-semibold text-muted">Outline</p>
      <ul className="flex flex-col">
        {headings.map((h) => (
          <li key={h.pos}>
            <button
              type="button"
              className={cn(
                "w-full cursor-pointer truncate rounded px-1.5 py-1 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800",
                h.level === 3 && "pl-5 text-muted"
              )}
              onClick={() => {
                const element = editor.view.nodeDOM(h.pos) as HTMLElement | null;
                element?.scrollIntoView({ block: "center", behavior: "smooth" });
                if (editor.isEditable) editor.commands.focus(h.pos + 1, { scrollIntoView: false });
              }}
            >
              {h.text || "Untitled section"}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
