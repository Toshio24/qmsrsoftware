"use client";

import { useEffect, useState, useTransition } from "react";
import type { Editor } from "@tiptap/react";
import { addCommentAction, resolveCommentAction } from "@/app/(shell)/documents/actions";
import { scrollToComment, type Anchor, type Highlightable } from "@/lib/editor/comment-marks";
import { formatDateTime } from "@/lib/domain/format";
import { cn } from "@/lib/utils";

export type CommentThread = Highlightable & {
  body: string;
  createdAt: Date;
  author: { fullName: string };
  resolvedBy: { fullName: string } | null;
  replies: { id: string; body: string; createdAt: Date; author: { fullName: string } }[];
};

function Composer({
  placeholder,
  onSubmit,
  autoFocus,
}: {
  placeholder: string;
  autoFocus?: boolean;
  onSubmit: (body: string) => Promise<{ error?: string }>;
}) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const send = () =>
    start(async () => {
      const result = await onSubmit(body);
      setError(result.error);
      if (!result.error) setBody("");
    });
  return (
    <div className="flex flex-col gap-1">
      <textarea
        autoFocus={autoFocus}
        aria-label={placeholder}
        placeholder={placeholder}
        className="input min-h-14"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
        }}
      />
      {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
      {body.trim() && (
        <button type="button" className="btn btn-primary btn-sm self-end" disabled={pending} onClick={send}>
          {pending ? "Posting…" : "Post"}
        </button>
      )}
    </div>
  );
}

export function CommentsPanel({
  documentId,
  threads,
  editor,
  draft,
  active,
  onActivate,
  onDraftDone,
  onChanged,
  canComment,
}: {
  documentId: string;
  threads: CommentThread[];
  editor: Editor | null;
  draft: Anchor | null;
  active: string | null;
  onActivate: (id: string) => void;
  onDraftDone: () => void;
  onChanged: () => void;
  canComment: boolean;
}) {
  const [showResolved, setShowResolved] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  const resolvedCount = threads.filter((t) => t.resolvedAt).length;
  const visible = threads.filter((t) => showResolved || !t.resolvedAt);

  useEffect(() => {
    if (active) document.getElementById(`thread-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const post = async (body: string, extra: { quote?: string; offset?: number; parentId?: string }) => {
    const result = await addCommentAction({ documentId, body, ...extra });
    if (!result.error) onChanged();
    return result;
  };

  return (
    <div className="flex flex-col gap-3">
      {draft && (
        <div className="panel flex flex-col gap-2 p-3">
          <p className="line-clamp-3 rounded bg-accent-50 px-2 py-1 text-xs dark:bg-accent-700/20">{draft.quote}</p>
          <Composer
            autoFocus
            placeholder="Comment on the selection"
            onSubmit={async (body) => {
              const result = await post(body, { quote: draft.quote, offset: draft.offset });
              if (!result.error) onDraftDone();
              return result;
            }}
          />
          <button type="button" className="btn btn-ghost btn-sm self-start" onClick={onDraftDone}>
            Cancel
          </button>
        </div>
      )}

      {visible.map((thread) => (
        <article
          key={thread.id}
          id={`thread-${thread.id}`}
          onClick={() => onActivate(thread.id)}
          className={cn(
            "panel flex flex-col gap-2 p-3",
            thread.resolvedAt && "opacity-70",
            active === thread.id && "border-amber-500"
          )}
        >
          {thread.quote && (
            <button
              type="button"
              className="line-clamp-2 cursor-pointer rounded bg-accent-50 px-2 py-1 text-left text-xs dark:bg-accent-700/20"
              onClick={() => editor && setMissing(scrollToComment(editor, thread) ? null : thread.id)}
            >
              {thread.quote}
            </button>
          )}
          {missing === thread.id && <p className="text-xs text-muted">That text has since been changed.</p>}
          {[thread, ...thread.replies].map((c) => (
            <div key={c.id}>
              <p className="text-xs text-muted">
                <span className="font-semibold text-foreground">{c.author.fullName}</span> ·{" "}
                {formatDateTime(c.createdAt)}
              </p>
              <p className="text-sm whitespace-pre-wrap">{c.body}</p>
            </div>
          ))}
          {thread.resolvedAt ? (
            <p className="text-xs text-muted">Resolved by {thread.resolvedBy?.fullName}</p>
          ) : (
            canComment && <Composer placeholder="Reply" onSubmit={(body) => post(body, { parentId: thread.id })} />
          )}
          {canComment && (
            <button
              type="button"
              className="btn btn-ghost btn-sm self-start"
              onClick={async () => {
                await resolveCommentAction(thread.id, !thread.resolvedAt);
                onChanged();
              }}
            >
              {thread.resolvedAt ? "Reopen" : "Resolve"}
            </button>
          )}
        </article>
      ))}

      {visible.length === 0 && !draft && (
        <p className="text-sm text-muted">
          {canComment ? "Select text to start a comment." : "No open comments."}
        </p>
      )}
      {resolvedCount > 0 && (
        <button type="button" className="btn btn-ghost btn-sm self-start" onClick={() => setShowResolved((v) => !v)}>
          {showResolved ? "Hide resolved" : `Show resolved (${resolvedCount})`}
        </button>
      )}
    </div>
  );
}
