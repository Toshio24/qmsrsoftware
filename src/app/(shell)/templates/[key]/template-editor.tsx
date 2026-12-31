"use client";

import { useState, useTransition } from "react";
import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import { documentExtensions } from "@/lib/editor/extensions";
import { useUnsavedWarning } from "@/components/use-unsaved-warning";
import { Toolbar } from "@/components/documents/toolbar";
import { saveTemplateAction } from "./actions";

export function TemplateEditor({ catalogKey, content }: { catalogKey: string; content: JSONContent }) {
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const [dirty, setDirty] = useState(false);
  useUnsavedWarning(dirty);
  const editor = useEditor({
    extensions: documentExtensions({ collaborative: false }),
    content,
    immediatelyRender: false,
    editorProps: { attributes: { class: "rich-content min-h-[50vh] focus:outline-none", "aria-label": "Template text" } },
    onUpdate: () => {
      setDirty(true);
      setMessage("Unsaved changes");
    },
  });
  if (!editor) return <p className="text-sm text-muted">Opening editor…</p>;

  const save = (json: string | null) =>
    start(async () => {
      const result = await saveTemplateAction(catalogKey, json);
      setMessage(result.error ?? "Saved");
      if (!result.error) setDirty(false);
      if (!result.error && json === null) window.location.reload();
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="sticky top-12 z-20 rounded-lg border border-line bg-surface px-2 py-1 lg:top-0">
        <Toolbar editor={editor} documentId="" recordTypes={[]} onError={setMessage} />
      </div>
      <div className="panel px-6 py-8 sm:px-12">
        <EditorContent editor={editor} />
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className="btn btn-primary" disabled={pending} onClick={() => save(JSON.stringify(editor.getJSON()))}>
          Save template
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={pending}
          onClick={() => window.confirm("Replace this template with the standard text?") && save(null)}
        >
          Restore standard text
        </button>
        <span role="status" className="text-sm text-muted">
          {message}
        </span>
      </div>
    </div>
  );
}
