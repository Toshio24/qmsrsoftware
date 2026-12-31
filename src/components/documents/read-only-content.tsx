"use client";

import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import { documentExtensions } from "@/lib/editor/extensions";

/** Renders frozen content through the editor schema, never as raw HTML. */
export function ReadOnlyContent({ content }: { content: JSONContent }) {
  const editor = useEditor({
    extensions: documentExtensions({ collaborative: false }),
    content,
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { class: "rich-content focus:outline-none" } },
  });
  return editor ? <EditorContent editor={editor} /> : <p className="text-sm text-muted">Loading document…</p>;
}
