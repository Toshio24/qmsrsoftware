"use client";

import { useRef, useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Highlighter,
  ImageIcon,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  MessageSquarePlus,
  Paperclip,
  Redo2,
  SeparatorHorizontal,
  Strikethrough,
  Table as TableIcon,
  TableProperties,
  Underline,
  Undo2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { recordsForInsertAction } from "@/app/(shell)/documents/actions";
import type { ItemType } from "@/generated/prisma/enums";

export type RecordType = { type: ItemType; label: string };

function Button({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      // Keep the text selection while clicking the toolbar.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "flex h-8 min-w-8 cursor-pointer items-center justify-center rounded px-1.5 text-sm disabled:opacity-30",
        active
          ? "bg-accent-100 text-accent-700 dark:bg-accent-700/30 dark:text-accent-100"
          : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
      )}
    >
      {children}
    </button>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px bg-neutral-300 dark:bg-neutral-700" />;
const selectClass = "h-8 cursor-pointer rounded border border-line bg-surface px-1.5 text-sm";

export async function uploadFile(file: File): Promise<{ url: string; filename: string }> {
  const body = new FormData();
  body.set("file", file);
  const response = await fetch("/api/assets", { method: "POST", body });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error ?? "Upload failed.");
  return json;
}

export function Toolbar({
  editor,
  documentId,
  recordTypes,
  onComment,
  onError,
}: {
  editor: Editor;
  documentId: string;
  recordTypes: RecordType[];
  /** Left out where there is nothing to comment on, as in a template. */
  onComment?: () => void;
  onError: (message: string) => void;
}) {
  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive("heading", { level: 1 })
        ? "1"
        : e.isActive("heading", { level: 2 })
          ? "2"
          : e.isActive("heading", { level: 3 })
            ? "3"
            : e.isActive("guidance")
              ? "guidance"
              : "0",
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      highlight: e.isActive("highlight"),
      left: e.isActive({ textAlign: "left" }),
      center: e.isActive({ textAlign: "center" }),
      right: e.isActive({ textAlign: "right" }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      link: e.isActive("link"),
      table: e.isActive("table"),
      undo: e.can().undo(),
      redo: e.can().redo(),
      hasSelection: !e.state.selection.empty,
    }),
  });

  const chain = () => editor.chain().focus();

  const upload = async (file: File | undefined, asImage: boolean) => {
    if (!file) return;
    try {
      const { url, filename } = await uploadFile(file);
      if (asImage) chain().setImage({ src: url, alt: filename }).run();
      else
        chain()
          .insertContent({ type: "text", text: filename, marks: [{ type: "link", attrs: { href: url } }] })
          .run();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Upload failed.");
    }
  };

  const insertRecords = async (type: ItemType) => {
    const records = await recordsForInsertAction(documentId, type);
    if (records.length === 0) return onError("There are no records of that type yet.");
    const cell = (kind: string, value: string) => ({
      type: kind,
      content: [{ type: "paragraph", content: [{ type: "text", text: value || "—" }] }],
    });
    chain()
      .insertContent({
        type: "table",
        content: [
          { type: "tableRow", content: ["ID", records[0]!.label, "Status"].map((v) => cell("tableHeader", v)) },
          ...records.map((r) => ({
            type: "tableRow",
            content: [r.code, r.title, r.status].map((v) => cell("tableCell", v)),
          })),
        ],
      })
      .run();
  };

  const applyLink = () => {
    const url = (linkUrl ?? "").trim();
    if (!url) chain().unsetLink().run();
    else {
      const href = /^(https?:|mailto:|\/)/i.test(url) ? url : `https://${url}`;
      if (editor.state.selection.empty && !editor.isActive("link")) {
        chain().insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href } }] }).run();
      } else chain().extendMarkRange("link").setLink({ href }).run();
    }
    setLinkUrl(null);
  };

  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-px">
      <Button label="Undo" disabled={!state.undo} onClick={() => chain().undo().run()}>
        <Undo2 className="h-4 w-4" />
      </Button>
      <Button label="Redo" disabled={!state.redo} onClick={() => chain().redo().run()}>
        <Redo2 className="h-4 w-4" />
      </Button>
      <Divider />
      <select
        aria-label="Text style"
        className={selectClass}
        value={state.block}
        onChange={(e) => {
          const value = e.target.value;
          if (value === "0") chain().setParagraph().run();
          else if (value === "guidance") chain().setNode("guidance").run();
          else chain().setHeading({ level: Number(value) as 1 | 2 | 3 }).run();
        }}
      >
        <option value="0">Normal text</option>
        <option value="1">Title</option>
        <option value="2">Heading</option>
        <option value="3">Subheading</option>
        <option value="guidance">Guidance (not printed)</option>
      </select>
      <Divider />
      <Button label="Bold (⌘B)" active={state.bold} onClick={() => chain().toggleBold().run()}>
        <Bold className="h-4 w-4" />
      </Button>
      <Button label="Italic (⌘I)" active={state.italic} onClick={() => chain().toggleItalic().run()}>
        <Italic className="h-4 w-4" />
      </Button>
      <Button label="Underline (⌘U)" active={state.underline} onClick={() => chain().toggleUnderline().run()}>
        <Underline className="h-4 w-4" />
      </Button>
      <Button label="Strikethrough" active={state.strike} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough className="h-4 w-4" />
      </Button>
      <Button label="Highlight" active={state.highlight} onClick={() => chain().toggleHighlight().run()}>
        <Highlighter className="h-4 w-4" />
      </Button>
      <Divider />
      <Button label="Align left" active={state.left} onClick={() => chain().setTextAlign("left").run()}>
        <AlignLeft className="h-4 w-4" />
      </Button>
      <Button label="Align center" active={state.center} onClick={() => chain().setTextAlign("center").run()}>
        <AlignCenter className="h-4 w-4" />
      </Button>
      <Button label="Align right" active={state.right} onClick={() => chain().setTextAlign("right").run()}>
        <AlignRight className="h-4 w-4" />
      </Button>
      <Divider />
      <Button label="Bulleted list" active={state.bullet} onClick={() => chain().toggleBulletList().run()}>
        <List className="h-4 w-4" />
      </Button>
      <Button label="Numbered list" active={state.ordered} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered className="h-4 w-4" />
      </Button>
      <Button label="Checklist" active={state.task} onClick={() => chain().toggleTaskList().run()}>
        <ListChecks className="h-4 w-4" />
      </Button>
      <Divider />
      <Button
        label="Link"
        active={state.link}
        onClick={() => setLinkUrl(linkUrl === null ? (editor.getAttributes("link").href ?? "") : null)}
      >
        <Link2 className="h-4 w-4" />
      </Button>
      <Button label="Insert image" onClick={() => imageInput.current?.click()}>
        <ImageIcon className="h-4 w-4" />
      </Button>
      <Button label="Attach a file" onClick={() => fileInput.current?.click()}>
        <Paperclip className="h-4 w-4" />
      </Button>
      <Button label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
        <TableIcon className="h-4 w-4" />
      </Button>
      <Button label="Page break" onClick={() => chain().insertContent([{ type: "pageBreak" }, { type: "paragraph" }]).run()}>
        <SeparatorHorizontal className="h-4 w-4" />
      </Button>
      <label className={cn("items-center gap-1", recordTypes.length ? "flex" : "hidden")}>
        <TableProperties aria-hidden className="ml-1 h-4 w-4 text-muted" />
        <select
          aria-label="Insert records as a table"
          className={selectClass}
          value=""
          onChange={(e) => e.target.value && void insertRecords(e.target.value as ItemType)}
        >
          <option value="">Insert records…</option>
          {recordTypes.map((r) => (
            <option key={r.type} value={r.type}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      {onComment && (
        <>
          <Divider />
          <Button label="Comment on selection" disabled={!state.hasSelection} onClick={onComment}>
            <MessageSquarePlus className="h-4 w-4" />
          </Button>
        </>
      )}

      {linkUrl !== null && (
        <div className="flex w-full items-center gap-2 py-1">
          <input
            autoFocus
            aria-label="Link address"
            placeholder="https://…  (leave empty to remove)"
            className="input max-w-md"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyLink();
              if (e.key === "Escape") setLinkUrl(null);
            }}
          />
          <button type="button" className="btn btn-primary" onClick={applyLink}>
            Apply
          </button>
        </div>
      )}

      {state.table && (
        <div className="flex w-full flex-wrap items-center gap-1 py-1">
          <span className="mr-1 text-xs font-medium text-muted">Table</span>
          {(
            [
              ["Row above", () => chain().addRowBefore().run()],
              ["Row below", () => chain().addRowAfter().run()],
              ["Column left", () => chain().addColumnBefore().run()],
              ["Column right", () => chain().addColumnAfter().run()],
              ["Delete row", () => chain().deleteRow().run()],
              ["Delete column", () => chain().deleteColumn().run()],
              ["Merge or split cells", () => chain().mergeOrSplit().run()],
              ["Delete table", () => chain().deleteTable().run()],
            ] as const
          ).map(([label, run]) => (
            <button
              key={label}
              type="button"
              className="btn btn-ghost btn-sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={run}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <input
        ref={imageInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(e) => {
          void upload(e.target.files?.[0], true);
          e.target.value = "";
        }}
      />
      <input
        ref={fileInput}
        type="file"
        hidden
        onChange={(e) => {
          void upload(e.target.files?.[0], false);
          e.target.value = "";
        }}
      />
    </div>
  );
}
