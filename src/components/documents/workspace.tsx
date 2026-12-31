"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Placeholder } from "@tiptap/extensions";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import { documentExtensions } from "@/lib/editor/extensions";
import { colorFor } from "@/lib/editor/color";
import { recordRestoreAction } from "@/app/(shell)/documents/actions";
import { keepAliveAction, sessionStandsAction } from "@/app/(shell)/keep-alive-action";
import { cn } from "@/lib/utils";
import { Toolbar, uploadFile, type RecordType } from "./toolbar";
import { Outline } from "./outline";
import { CommentsPanel, type CommentThread } from "./comments-panel";
import { SuggestionsPanel } from "./suggestions-panel";
import { CompareView, type Version } from "./compare-view";
import { Suggesting, setSuggesting } from "@/lib/editor/suggesting";
import { CommentMarks, anchorFor, showComments, type Anchor } from "@/lib/editor/comment-marks";

type Props = {
  documentId: string;
  title: string;
  comments: CommentThread[];
  canComment: boolean;
  recordTypes: RecordType[];
  /** Names by user id, to show who made each suggestion. */
  people: Record<string, string>;
  /** Set while a new revision awaits signatures, to compare with the controlled one. */
  compare?: { before: Version; after: Version };
  /** The review and approval panel. */
  review: React.ReactNode;
  /** The traceability panel, and how many links it holds. */
  trace: React.ReactNode;
  traceCount: number;
} & (
  | {
      mode: "edit";
      collabUrl: string;
      token: string;
      user: { id: string; name: string };
      restore?: { updateId: string; content: JSONContent };
    }
  | { mode: "read"; content: JSONContent }
);

type Connection = { provider: HocuspocusProvider; ydoc: Y.Doc };
type Presence = { name: string; color: string };
type Mode = "editing" | "suggesting" | "commenting";

const MODES: Record<Mode, string> = {
  editing: "Editing: change the text directly",
  suggesting: "Suggesting: changes wait to be accepted",
  commenting: "Commenting: highlight and comment only",
};

/** Comment state shared by the highlights in the text and the side panel. */
function useCommentState() {
  const [draft, setDraft] = useState<Anchor | null>(null);
  const [active, setOpened] = useState<string | null>(null);
  const [tab, setTab] = useState<"review" | "comments" | "links">("review");
  // Opening a thread also brings the comments forward.
  const setActive = useCallback((id: string | null) => {
    setOpened(id);
    if (id) setTab("comments");
  }, []);
  return { draft, setDraft, active, setActive, tab, setTab };
}
type Comments = ReturnType<typeof useCommentState>;

/** The selection inside the text, which also works where the text is locked. */
function selectionIn(editor: Editor): { from: number; to: number; rect: DOMRect } | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const dom = editor.view.dom;
  if (!dom.contains(range.startContainer) || !dom.contains(range.endContainer)) return null;
  const from = editor.view.posAtDOM(range.startContainer, range.startOffset);
  const to = editor.view.posAtDOM(range.endContainer, range.endOffset);
  return from < to ? { from, to, rect: range.getBoundingClientRect() } : null;
}

export function DocumentWorkspace(props: Props) {
  const router = useRouter();
  const [connection, setConnection] = useState<Connection | null>(null);
  const [online, setOnline] = useState(false);
  const [synced, setSynced] = useState(false);
  const [unsynced, setUnsynced] = useState(0);
  const [refused, setRefused] = useState(false);
  const [others, setOthers] = useState<Presence[]>([]);

  const collabUrl = props.mode === "edit" ? props.collabUrl : null;
  const token = useRef(props.mode === "edit" ? props.token : "");
  useEffect(() => {
    if (props.mode === "edit") token.current = props.token;
  });

  useEffect(() => {
    if (!collabUrl) return;
    const ydoc = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: collabUrl,
      name: props.documentId,
      document: ydoc,
      token: () => token.current,
      onStatus: ({ status }) => {
        setOnline(status === "connected");
        if (status !== "connected") setSynced(false);
      },
      onSynced: ({ state }) => {
        setSynced(state);
        if (state) setRefused(false);
      },
      onUnsyncedChanges: ({ number }) => setUnsynced(number),
      onAuthenticationFailed: () => setRefused(true),
      onStateless: () => router.refresh(),
      onAwarenessChange: ({ states }) => {
        const seen = new Map<string, Presence>();
        for (const s of states) {
          if (s.clientId !== ydoc.clientID && s.user) seen.set(s.user.name, s.user);
        }
        setOthers([...seen.values()]);
      },
    });
    setConnection({ provider, ydoc });
    return () => {
      provider.destroy();
      ydoc.destroy();
      setConnection(null);
    };
  }, [collabUrl, props.documentId, router]);

  // Reading and scrolling a long document is activity too; without this the
  // idle timeout would sign an author out and refuse their next keystroke.
  useEffect(() => {
    if (!collabUrl) return;
    let active = false;
    const mark = () => (active = true);
    const events = ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const timer = window.setInterval(async () => {
      if (!active) return;
      active = false;
      if (!(await keepAliveAction())) setRefused(true);
    }, 60_000);
    return () => {
      window.clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, mark));
    };
  }, [collabUrl]);

  // A change that isn't getting through may mean the session has ended.
  const stuck = Boolean(collabUrl) && (unsynced > 0 || !online);
  useEffect(() => {
    if (!stuck || refused) return;
    const check = async () => {
      if (!(await sessionStandsAction().catch(() => true))) setRefused(true);
    };
    const soon = window.setTimeout(check, 1200);
    const timer = window.setInterval(check, 3000);
    return () => {
      window.clearTimeout(soon);
      window.clearInterval(timer);
    };
  }, [stuck, refused]);

  // Don't let someone close the tab while a change is still on its way.
  useEffect(() => {
    if (unsynced === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsynced]);

  const commentsChanged = useCallback(() => {
    connection?.provider.sendStateless("comments");
    router.refresh();
  }, [connection, router]);

  if (props.mode === "read") {
    return <ReadSurface {...props} onCommentsChanged={commentsChanged} />;
  }

  const saveState = refused
    ? "Signed out. Copy any unsaved text, then reload to sign in."
    : !online
      ? unsynced > 0
        ? "Offline. Your latest changes are not saved yet."
        : "Connecting to the sync server…"
      : unsynced > 0
        ? "Saving…"
        : "All changes saved";

  const status = (
    <div className="flex items-center gap-2">
      <div className="flex -space-x-1.5" aria-label={`Also here: ${others.map((o) => o.name).join(", ") || "no one"}`}>
        {others.map((o) => (
          <span
            key={o.name}
            title={o.name}
            className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-surface text-[11px] font-semibold text-white"
            style={{ background: o.color }}
          >
            {o.name.slice(0, 1).toUpperCase()}
          </span>
        ))}
      </div>
      <span role="status" className={cn("text-xs", refused || (!online && unsynced > 0) ? "text-red-700" : "text-muted")}>
        {saveState}
      </span>
    </div>
  );

  if (!connection) return <p className="text-sm text-muted">Opening editor…</p>;
  return (
    <EditSurface
      {...props}
      connection={connection}
      synced={synced && !refused}
      status={status}
      onCommentsChanged={commentsChanged}
    />
  );
}

function Frame({
  editor,
  toolbar,
  notice,
  documentId,
  comments,
  canComment,
  review,
  trace,
  traceCount,
  people,
  compare,
  canResolve,
  state,
  onCommentsChanged,
  children,
}: {
  editor: Editor | null;
  toolbar?: React.ReactNode;
  notice?: React.ReactNode;
  documentId: string;
  comments: CommentThread[];
  canComment: boolean;
  review: React.ReactNode;
  trace: React.ReactNode;
  traceCount: number;
  people: Record<string, string>;
  compare?: { before: Version; after: Version };
  /** Whether this person may accept and reject suggestions right now. */
  canResolve: boolean;
  state: Comments;
  onCommentsChanged: () => void;
  children: React.ReactNode;
}) {
  const [view, setView] = useState<"compare" | "document">(compare ? "compare" : "document");
  const open = comments.filter((c) => !c.resolvedAt).length;
  const { draft, setDraft, active, setActive, tab, setTab } = state;
  const activeTab = draft ? "comments" : tab;
  const comparing = Boolean(compare) && view === "compare";

  useEffect(() => {
    if (editor) showComments(editor, comments, active);
  }, [editor, comments, active]);

  // A "Comment" button beside whatever is selected, as in other editors.
  const paper = useRef<HTMLDivElement>(null);
  const [bubble, setBubble] = useState<{ top: number; anchor: Anchor } | null>(null);
  useEffect(() => {
    if (!editor || !canComment) return;
    const update = () => {
      const selected = selectionIn(editor);
      const anchor = selected && anchorFor(editor, selected.from, selected.to);
      setBubble(
        anchor && paper.current
          ? { top: selected!.rect.top - paper.current.getBoundingClientRect().top, anchor }
          : null
      );
    };
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, [editor, canComment]);

  return (
    <div className="flex flex-col gap-3">
      {compare && (
        <div className="no-print flex gap-1" role="group" aria-label="View">
          {(
            [
              ["compare", "Compare side by side"],
              ["document", "Read and comment"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
              className={cn("btn btn-sm", view === key ? "btn-primary" : "btn-secondary")}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {toolbar && (
        <div className="no-print z-20 rounded-lg border border-line bg-surface px-2 py-1 sm:sticky sm:top-12 lg:top-0">{toolbar}</div>
      )}
      {notice}
      <div
        className={cn(
          "grid gap-4",
          comparing ? "xl:grid-cols-[minmax(0,1fr)_20rem]" : "xl:grid-cols-[12rem_minmax(0,1fr)_20rem]"
        )}
      >
        <div className={cn("no-print hidden", !comparing && "xl:block")}>
          <div className="sticky top-16 max-h-[calc(100vh-5rem)] overflow-y-auto">
            {editor && <Outline editor={editor} />}
          </div>
        </div>
        <div className="min-w-0">
          {comparing && <CompareView {...compare!} />}
          <div
            ref={paper}
            hidden={comparing}
            className="panel relative mx-auto w-full max-w-[52rem] px-6 py-8 sm:px-12"
          >
            {children}
            {bubble && (
              <button
                type="button"
                className="btn btn-secondary btn-sm no-print absolute right-2 z-10 shadow-md"
                style={{ top: Math.max(bubble.top, 4) }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setDraft(bubble.anchor);
                  setBubble(null);
                }}
              >
                Comment
              </button>
            )}
          </div>
        </div>
        <aside className="no-print flex flex-col gap-3">
          <div role="tablist" className="flex gap-1 border-b border-line">
            {(
              [
                ["review", "Approval"],
                ["comments", `Comments${open ? ` (${open})` : ""}`],
                ["links", `Links${traceCount ? ` (${traceCount})` : ""}`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                onClick={() => {
                  setTab(key);
                  if (key !== "comments") {
                    setDraft(null);
                    setActive(null);
                  }
                }}
                className={cn(
                  "-mb-px cursor-pointer border-b-2 px-2 py-1.5 text-sm",
                  activeTab === key ? "border-accent-600 font-medium" : "border-transparent text-muted"
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {editor && !comparing && <SuggestionsPanel editor={editor} people={people} canResolve={canResolve} />}
          <div hidden={activeTab !== "review"}>{review}</div>
          <div hidden={activeTab !== "links"}>{trace}</div>
          <div hidden={activeTab !== "comments"}>
            <CommentsPanel
              documentId={documentId}
              threads={comments}
              editor={editor}
              draft={draft}
              active={active}
              onActivate={setActive}
              onDraftDone={() => {
                setDraft(null);
                setTab("comments");
              }}
              onChanged={onCommentsChanged}
              canComment={canComment}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}

function ReadSurface(props: Extract<Props, { mode: "read" }> & { onCommentsChanged: () => void }) {
  const state = useCommentState();
  const editor = useEditor({
    extensions: [
      ...documentExtensions({ collaborative: false }),
      CommentMarks.configure({ onOpen: state.setActive }),
    ],
    content: props.content,
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { class: "rich-content focus:outline-none", "aria-label": "Document text" } },
  });
  useEffect(() => {
    if (editor) editor.commands.setContent(props.content);
  }, [editor, props.content]);

  return (
    <Frame
      {...props}
      editor={editor}
      state={state}
      canResolve={false}
      notice={
        props.canComment && (
          <p className="no-print text-xs text-muted">
            The text is locked. Select any words to highlight and comment on them.
          </p>
        )
      }
    >
      <h1 className="mb-6 text-2xl font-semibold text-balance break-words">{props.title}</h1>
      <EditorContent editor={editor} />
    </Frame>
  );
}

function EditSurface(
  props: Extract<Props, { mode: "edit" }> & {
    connection: Connection;
    synced: boolean;
    status: React.ReactNode;
    onCommentsChanged: () => void;
  }
) {
  const router = useRouter();
  const { connection, synced, restore, documentId } = props;
  const state = useCommentState();
  const [mode, setMode] = useState<Mode>("editing");
  const [error, setError] = useState<string | null>(null);
  const [hideGuidance, setHideGuidance] = useState(false);
  const restored = useRef<string | null>(null);

  const editor = useEditor(
    {
      extensions: [
        ...documentExtensions({ collaborative: true }),
        Collaboration.configure({ document: connection.ydoc }),
        CollaborationCaret.configure({
          provider: connection.provider,
          user: { name: props.user.name, color: colorFor(props.user.id) },
        }),
        Placeholder.configure({ placeholder: "Write here…", showOnlyCurrent: true }),
        Suggesting.configure({
          userId: props.user.id,
          onRefused: () =>
            setError(
              "That change spans too much to record as a suggestion (for example, across table cells). Do it in smaller pieces, or switch to Editing."
            ),
        }),
        CommentMarks.configure({ onOpen: state.setActive }),
      ],
      editable: false,
      immediatelyRender: false,
      editorProps: {
        attributes: { class: "rich-content min-h-[50vh] focus:outline-none", "aria-label": "Document text" },
        // Pasted or dropped files are uploaded, so the document never holds
        // links to files that could later change or disappear.
        handlePaste: (view, event) => {
          const data = event.clipboardData;
          // Spreadsheets and word processors also offer a picture of what was
          // copied; where there is real text, that is what should be pasted.
          if (data?.getData("text/plain").trim()) return false;
          return insertFiles(view, data?.files);
        },
        handleDrop: (view, event) => insertFiles(view, event.dataTransfer?.files),
        // Take in a click at once. If someone else's change redraws the text
        // before the editor has noticed it, the cursor jumps back to where it
        // was and the next words are typed in the wrong place.
        handleDOMEvents: {
          mouseup: (view) => {
            (view as unknown as { domObserver: { flush: () => void } }).domObserver.flush();
            return false;
          },
        },
      },
    },
    [connection]
  );

  /** Pictures go in as pictures, anything else as a link to the uploaded copy. */
  function insertFiles(view: import("@tiptap/pm/view").EditorView, list: FileList | undefined) {
    const files = [...(list ?? [])];
    if (files.length === 0) return false;
    for (const file of files) {
      uploadFile(file)
        .then(({ url, filename }) => {
          const { schema } = view.state;
          const node = /^image\/(png|jpeg|gif|webp)$/.test(file.type)
            ? schema.nodes.image!.create({ src: url, alt: filename })
            : schema.text(filename, [schema.marks.link!.create({ href: url })]);
          view.dispatch(view.state.tr.replaceSelectionWith(node, false));
        })
        .catch((e: Error) => setError(e.message));
    }
    return true;
  }

  // Typing is allowed only once the server copy has arrived, and not while commenting.
  useEffect(() => {
    editor?.setEditable(synced && mode !== "commenting", false);
  }, [editor, synced, mode]);

  useEffect(() => {
    if (editor) setSuggesting(editor.view, mode === "suggesting");
  }, [editor, mode]);

  useEffect(() => {
    if (!editor || !synced || !restore || restored.current === restore.updateId) return;
    restored.current = restore.updateId;
    // A restore is a direct change, whatever mode is chosen.
    setSuggesting(editor.view, false);
    setMode("editing");
    if (window.confirm("Replace the current text with the earlier version? The change is recorded under your name.")) {
      editor.commands.setContent(restore.content, { emitUpdate: true });
      void recordRestoreAction(documentId, restore.updateId);
    }
    router.replace(`/documents/${documentId}`);
  }, [editor, synced, restore, documentId, router]);

  return (
    <Frame
      {...props}
      editor={editor}
      state={state}
      canResolve={synced && mode !== "commenting"}
      toolbar={
        editor && (
          <>
            {mode !== "commenting" && (
              <Toolbar
                editor={editor}
                documentId={documentId}
                recordTypes={props.recordTypes}
                onComment={() => {
                  const { from, to } = editor.state.selection;
                  state.setDraft(anchorFor(editor, from, to));
                }}
                onError={setError}
              />
            )}
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 px-1 pt-1",
                mode !== "commenting" && "border-t border-line"
              )}
            >
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as Mode)}
                  className={cn(
                    "h-8 cursor-pointer rounded border px-1.5 text-sm font-medium",
                    mode === "suggesting"
                      ? "border-green-600 bg-green-50 text-green-900 dark:bg-green-950 dark:text-green-100"
                      : mode === "commenting"
                        ? "border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"
                        : "border-line bg-surface"
                  )}
                >
                  {Object.entries(MODES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  <input type="checkbox" checked={hideGuidance} onChange={(e) => setHideGuidance(e.target.checked)} />
                  Hide guidance
                </label>
              </div>
              {props.status}
            </div>
          </>
        )
      }
      notice={
        error && (
          <p role="alert" className="panel flex items-center justify-between gap-3 px-3 py-2 text-sm text-red-700">
            {error}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setError(null)}>
              Dismiss
            </button>
          </p>
        )
      }
    >
      <h1 className="mb-6 text-2xl font-semibold text-balance break-words">{props.title}</h1>
      {!synced && <Loading />}
      <div className={cn(hideGuidance && "hide-guidance")}>
        <EditorContent editor={editor} />
      </div>
    </Frame>
  );
}

/** A sleeping sync server says nothing while it wakes, so show time, not a percentage. */
function Loading() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  if (seconds < 4) return <p className="text-sm text-muted">Loading document…</p>;
  return (
    <div className="flex flex-col items-start gap-2 text-sm text-muted">
      <p role="status">Waking the editing server. This can take about a minute.</p>
      <p aria-hidden="true" className="tabular-nums">
        {seconds} seconds so far
      </p>
      {seconds >= 120 && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
          Refresh the page
        </button>
      )}
    </div>
  );
}
