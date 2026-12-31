// Comment highlights. They are decorations, not document content, so commenting
// never changes the text and works on locked revisions too.

import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";

export type Anchor = { quote: string; offset: number };
export type Highlightable = { id: string; quote: string | null; anchorFrom: unknown; resolvedAt: Date | null };
type State = { threads: Highlightable[]; active: string | null };

/** The document as one string, with the position of every character. */
function textIndex(doc: PMNode) {
  let text = "";
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (text) {
      text += "\n";
      positions.push(pos);
    }
    node.forEach((child, offset) => {
      for (let i = 0; i < (child.text?.length ?? 0); i++) {
        text += child.text![i];
        positions.push(pos + 1 + offset + i);
      }
    });
    return false;
  });
  return { text, positions };
}

/** Finds the quoted words; if they occur more than once, the nearest to where they were. */
function locate(index: ReturnType<typeof textIndex>, quote: string, offset: number) {
  let best = -1;
  for (let at = index.text.indexOf(quote); at >= 0; at = index.text.indexOf(quote, at + 1)) {
    if (best < 0 || Math.abs(at - offset) < Math.abs(best - offset)) best = at;
  }
  if (best < 0 || !quote) return null;
  return { from: index.positions[best]!, to: index.positions[best + quote.length - 1]! + 1 };
}

const offsetOf = (thread: Highlightable) => (typeof thread.anchorFrom === "number" ? thread.anchorFrom : 0);

/** The quote and position for a new comment on the selected range. */
export function anchorFor(editor: Editor, from: number, to: number): Anchor | null {
  const index = textIndex(editor.state.doc);
  const start = index.positions.findIndex((p) => p >= from);
  if (start < 0) return null;
  let end = start;
  while (end < index.positions.length && index.positions[end]! < to) end++;
  const quote = index.text.slice(start, Math.min(end, start + 500));
  return quote.trim() ? { quote, offset: start } : null;
}

const key = new PluginKey<State>("commentMarks");

export const CommentMarks = Extension.create<{ onOpen: (id: string) => void }>({
  name: "commentMarks",
  addOptions: () => ({ onOpen: () => {} }),
  addProseMirrorPlugins() {
    const { onOpen } = this.options;
    const ranges = (doc: PMNode, state: State) => {
      const index = textIndex(doc);
      return state.threads
        .filter((t) => !t.resolvedAt && t.quote)
        .flatMap((t) => {
          const range = locate(index, t.quote!, offsetOf(t));
          return range ? [{ id: t.id, ...range }] : [];
        });
    };
    return [
      new Plugin<State>({
        key,
        state: {
          init: () => ({ threads: [], active: null }),
          apply: (tr, value) => ({ ...value, ...tr.getMeta(key) }),
        },
        props: {
          decorations(state) {
            const own = key.getState(state)!;
            return DecorationSet.create(
              state.doc,
              ranges(state.doc, own).map((r) =>
                Decoration.inline(r.from, r.to, {
                  class: r.id === own.active ? "comment-mark comment-mark-active" : "comment-mark",
                  "data-thread": r.id,
                })
              )
            );
          },
          handleDOMEvents: {
            // A DOM listener, so highlights are clickable in locked text too.
            click: (_view, event) => {
              const id = (event.target as HTMLElement).closest?.("[data-thread]")?.getAttribute("data-thread");
              if (id) onOpen(id);
              return false;
            },
          },
        },
      }),
    ];
  },
});

export function showComments(editor: Editor, threads: Highlightable[], active: string | null) {
  editor.view.dispatch(editor.state.tr.setMeta(key, { threads, active }).setMeta("addToHistory", false));
}

/** Scrolls to a thread's words. False if they have since been changed. */
export function scrollToComment(editor: Editor, thread: Highlightable) {
  if (!thread.quote) return false;
  const range = locate(textIndex(editor.state.doc), thread.quote, offsetOf(thread));
  if (!range) return false;
  (editor.view.domAtPos(range.from).node.parentElement as HTMLElement | null)?.scrollIntoView({
    block: "center",
    behavior: "smooth",
  });
  return true;
}
