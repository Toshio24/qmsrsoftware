// Suggesting mode (client only): while it is on, edits are recorded as
// suggestions instead of changing the text. Each can be accepted or rejected.

import { Extension } from "@tiptap/core";
import type { Node as PMNode, ResolvedPos, Slice } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import {
  applySuggestion,
  disableSuggestChanges,
  enableSuggestChanges,
  isSuggestChangesEnabled,
  revertSuggestion,
  suggestChanges,
  suggestChangesKey,
  transformToSuggestionTransaction,
} from "@handlewithcare/prosemirror-suggest-changes";
import type { EditorView } from "@tiptap/pm/view";
import { SUGGESTION_MARKS } from "./extensions";

/** Changes that must go straight through: other people's, undo, and accept or reject. */
function isDirect(tr: Transaction) {
  const sync = tr.getMeta("y-sync$") ?? {};
  return (
    !tr.docChanged ||
    tr.getMeta("history$") ||
    tr.getMeta("collab$") ||
    sync.isUndoRedoOperation ||
    sync.isChangeOrigin ||
    "skip" in (tr.getMeta(suggestChangesKey) ?? {})
  );
}

const cellOf = ($pos: ResolvedPos) => {
  for (let depth = $pos.depth; depth > 0; depth--) {
    if (/^table(Cell|Header)$/.test($pos.node(depth).type.name)) return $pos.before(depth);
  }
  return null;
};

/** The text and block structure, ignoring how text is split and any spacers. */
export function shapeOf(doc: PMNode) {
  const parts: string[] = [];
  doc.descendants((node) => {
    if (node.isText) {
      const names = node.marks.map((m) => m.type.name).join();
      for (const char of node.text!) if (char !== "\u200B") parts.push(char + names);
    } else parts.push(`<${node.type.name}>`);
  });
  return parts.join("\u0001");
}

function rejected(state: EditorState) {
  const target = {
    state,
    dispatch(tr: Transaction) {
      this.state = this.state.apply(tr);
    },
  };
  settleAll(target, false);
  return shapeOf(target.state.doc);
}

/**
 * The suggestion equivalent of an edit, or null if it can't be recorded
 * faithfully. An edit inside one paragraph is always fine (see the fuzz test);
 * anything wider is proven by checking that rejecting restores what was there.
 */
export function toSuggestion(tr: Transaction, state: EditorState, newId: () => string): Transaction | null {
  let local = true;
  for (let i = 0; i < tr.steps.length; i++) {
    const { from, to, slice } = tr.steps[i] as unknown as { from?: number; to?: number; slice?: Slice };
    // Pasting whole blocks goes beyond one paragraph even at a cursor.
    slice?.content.forEach((node) => node.isInline || (local = false));
    const doc = tr.docs[i]!;
    if (from === undefined || to === undefined) {
      local = false;
      continue;
    }
    const $from = doc.resolve(from);
    const $to = doc.resolve(to);
    if (cellOf($from) !== cellOf($to)) return null;
    if (!$from.sameParent($to) || !$from.parent.isTextblock) local = false;
  }
  try {
    const suggestion = transformToSuggestionTransaction(tr, state, newId);
    if (!local) {
      const next = state.apply(suggestion);
      next.doc.check();
      if (rejected(next) !== rejected(state)) return null;
    }
    return suggestion;
  } catch {
    return null;
  }
}

/**
 * Where the cursor really is. Read from the browser, because the editor's own
 * copy lags when a key follows a cursor movement immediately.
 */
function cursorOf(view: EditorView) {
  const selection = window.getSelection();
  if (!view.state.selection.empty || !selection?.isCollapsed || !selection.focusNode) return null;
  if (!view.dom.contains(selection.focusNode)) return null;
  return view.posAtDOM(selection.focusNode, selection.focusOffset);
}

/** The character Backspace (-1) or Delete (1) should strike, within one paragraph. */
export function strikeTarget(doc: PMNode, cursor: number | null, direction: 1 | -1) {
  if (cursor === null) return null;
  let pos = cursor;
  for (;;) {
    const $pos = doc.resolve(pos);
    const node = direction > 0 ? $pos.nodeAfter : $pos.nodeBefore;
    if (!node?.isText) return null;
    const struck = node.marks.some((m) => m.type.name === "deletion");
    if (!struck && node.text !== "\u200B") {
      const segments = [...new Intl.Segmenter().segment(node.text!)];
      const size = segments[direction > 0 ? 0 : segments.length - 1]!.segment.length;
      return direction > 0 ? { cursor: pos, from: pos, to: pos + size } : { cursor: pos, from: pos - size, to: pos };
    }
    pos += direction * node.nodeSize;
  }
}

export const Suggesting = Extension.create<{ userId: string; onRefused: () => void }>({
  name: "suggesting",
  addOptions: () => ({ userId: "", onRefused: () => {} }),
  addProseMirrorPlugins: () => [suggestChanges()],
  addKeyboardShortcuts() {
    // Browsers handle deletion inconsistently around struck-out text, so while
    // suggesting, strike the next character that isn't already struck.
    const strike = (direction: 1 | -1) => () => {
      const { view } = this.editor;
      if (!isSuggestChangesEnabled(view.state)) return false;
      const target = strikeTarget(view.state.doc, cursorOf(view), direction);
      if (!target) return false;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target.cursor)));
      view.dispatch(view.state.tr.delete(target.from, target.to).scrollIntoView());
      return true;
    };
    return { Delete: strike(1), "Ctrl-d": strike(1), Backspace: strike(-1) };
  },
  dispatchTransaction({ transaction, next }) {
    const { state } = this.editor.view;
    if (!isSuggestChangesEnabled(state) || isDirect(transaction)) return next(transaction);
    const newId = () => `${this.options.userId}:${Math.random().toString(36).slice(2, 9)}`;
    const suggestion = toSuggestion(transaction, state, newId);
    if (suggestion) next(suggestion);
    else this.options.onRefused();
  },
});

export function setSuggesting(view: EditorView, on: boolean) {
  (on ? enableSuggestChanges : disableSuggestChanges)(view.state, view.dispatch);
}

export type Suggestion = {
  id: string;
  authorId: string;
  from: number;
  to: number;
  added: string;
  removed: string;
  formatted: boolean;
};

export function listSuggestions(doc: PMNode): Suggestion[] {
  const found = new Map<string, Suggestion>();
  const lastBlock = new Map<string, number>();
  doc.descendants((node, pos) => {
    for (const mark of node.marks) {
      if (!SUGGESTION_MARKS.includes(mark.type.name)) continue;
      const id = String(mark.attrs.id);
      let entry = found.get(id);
      if (!entry) {
        entry = { id, authorId: id.split(":")[0]!, from: pos, to: pos, added: "", removed: "", formatted: false };
        found.set(id, entry);
      }
      entry.from = Math.min(entry.from, pos);
      entry.to = Math.max(entry.to, pos + node.nodeSize);
      const text = (node.isText ? node.text! : node.textContent || `[${node.type.name}]`).replaceAll("\u200B", "");
      // Show a paragraph break where a suggestion runs over more than one.
      const block = node.isText ? doc.resolve(pos).start() : pos;
      const gap = (so: string) => (so && text && lastBlock.get(id) !== block ? `${so} ¶ ${text}` : so + text);
      if (mark.type.name === "insertion") entry.added = gap(entry.added);
      else if (mark.type.name === "deletion") entry.removed = gap(entry.removed);
      else entry.formatted = true;
      lastBlock.set(id, block);
    }
  });
  return [...found.values()].sort((a, b) => a.from - b.from);
}

/** Anything with a state and a way to change it; the editor view qualifies. */
type Target = Pick<EditorView, "state" | "dispatch">;

export function resolveSuggestion(target: Target, s: Suggestion, accept: boolean) {
  const command = accept ? applySuggestion : revertSuggestion;
  command(s.id)(target.state, (tr) => target.dispatch(tr));
  removeSpacers(target);
}

export function settleAll(target: Target, accept: boolean) {
  // Re-read each time: settling one moves the positions of the rest.
  for (let left = listSuggestions(target.state.doc).length; left > 0; left--) {
    const next = listSuggestions(target.state.doc)[0];
    if (next) resolveSuggestion(target, next, accept);
  }
}

/**
 * The library anchors suggested paragraph breaks with invisible characters.
 * Once a suggestion is settled none of them may stay in the text.
 */
function removeSpacers(target: Target) {
  const spacers: number[] = [];
  target.state.doc.descendants((node, pos) => {
    if (!node.isText || node.marks.some((m) => SUGGESTION_MARKS.includes(m.type.name))) return;
    for (let i = node.text!.indexOf("\u200B"); i >= 0; i = node.text!.indexOf("\u200B", i + 1)) spacers.push(pos + i);
  });
  if (spacers.length === 0) return;
  const tr = target.state.tr;
  for (const pos of spacers.reverse()) tr.delete(pos, pos + 1);
  target.dispatch(tr.setMeta(suggestChangesKey, { skip: true }));
}
