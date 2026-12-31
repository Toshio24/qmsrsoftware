// The document schema. Shared by the browser editor, the sync server and the
// server-side renderer, so all three agree on what a document can contain.

import { Mark, Node, mergeAttributes, type Extensions } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Document from "@tiptap/extension-document";
import Blockquote from "@tiptap/extension-blockquote";
import CodeBlock from "@tiptap/extension-code-block";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import { BulletList, ListItem, OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";

/** Instructions to the author. Never printed or part of the approved copy. */
export const Guidance = Node.create({
  name: "guidance",
  group: "block",
  content: "inline*",
  defining: true,
  parseHTML: () => [{ tag: "div[data-guidance]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "div",
    mergeAttributes(HTMLAttributes, { "data-guidance": "", class: "guidance" }),
    0,
  ],
});

/** Only uploaded files: a picture hosted elsewhere could change after signing. */
const LocalImage = Image.extend({
  parseHTML: () => [{ tag: 'img[src^="/api/assets/"]' }],
});

export const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  parseHTML: () => [{ tag: "div[data-page-break]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "div",
    mergeAttributes(HTMLAttributes, { "data-page-break": "", class: "page-break" }),
  ],
});

// Suggested changes: what someone proposed to add, remove or reformat, waiting
// for someone to accept or reject it. Mark ids are "<userId>:<random>".
export const SUGGESTION_MARKS = ["insertion", "deletion", "modification"];

const suggestionMark = (name: string, tag: string, excludes: string) =>
  Mark.create({
    name,
    inclusive: false,
    excludes,
    addAttributes() {
      const data = (attr: string) => ({
        default: null,
        parseHTML: (el: HTMLElement) => JSON.parse(el.getAttribute(`data-${attr.toLowerCase()}`) ?? "null"),
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs[attr] == null ? {} : { [`data-${attr.toLowerCase()}`]: JSON.stringify(attrs[attr]) },
      });
      return name === "modification"
        ? { id: data("id"), type: data("type"), attrName: data("attrName"), previousValue: data("previousValue"), newValue: data("newValue") }
        : { id: data("id") };
    },
    parseHTML: () => [{ tag: `${tag}[data-id]`, priority: 100 }],
    renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes, { class: `suggest-${name}` }), 0],
  });

// Nodes that contain blocks allow no marks by default; a suggested paragraph,
// list item or table row needs the suggestion marks on the block itself.
const marks = SUGGESTION_MARKS.join(" ");

export function documentExtensions({ collaborative }: { collaborative: boolean }): Extensions {
  return [
    Document.extend({ marks }),
    BulletList.extend({ marks }),
    OrderedList.extend({ marks }),
    ListItem.extend({ marks }),
    Blockquote.extend({ marks }),
    CodeBlock.extend({ marks }),
    Table.extend({ marks }).configure({ resizable: true }),
    TableRow.extend({ marks }),
    TableHeader.extend({ marks }),
    TableCell.extend({ marks }),
    StarterKit.configure({
      document: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      blockquote: false,
      codeBlock: false,
      // Collaboration brings its own per-user undo stack.
      ...(collaborative ? { undoRedo: false as const } : {}),
      link: { openOnClick: false, protocols: ["http", "https", "mailto"] },
    }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Highlight,
    LocalImage,
    TaskList.extend({ marks }),
    TaskItem.extend({ marks }).configure({ nested: true }),
    Guidance,
    PageBreak,
    suggestionMark("insertion", "ins", "insertion deletion modification"),
    suggestionMark("deletion", "del", "insertion deletion modification"),
    suggestionMark("modification", "span", "insertion deletion"),
  ];
}

/** Name of the Yjs XML fragment holding the document body. */
export const FRAGMENT = "default";
