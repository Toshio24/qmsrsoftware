// Conversions between the editor's JSON and Yjs, plus helpers over JSON.

import { getSchema, type JSONContent } from "@tiptap/core";
import { prosemirrorJSONToYDoc, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { documentExtensions, FRAGMENT, SUGGESTION_MARKS } from "./extensions";

const schema = getSchema(documentExtensions({ collaborative: true }));

export function jsonToUpdate(json: JSONContent): Uint8Array {
  return Y.encodeStateAsUpdate(prosemirrorJSONToYDoc(schema, json, FRAGMENT));
}

export function ydocToJSON(ydoc: Y.Doc): JSONContent {
  const json = yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment(FRAGMENT)) as JSONContent;
  return json.content?.length ? json : { type: "doc", content: [{ type: "paragraph" }] };
}

/** Validates and normalizes JSON against the schema; throws if it can't be a document. */
export function assertValidContent(json: unknown): JSONContent {
  const node = schema.nodeFromJSON(json as JSONContent);
  node.check();
  return node.toJSON() as JSONContent;
}

export function textOf(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map(textOf).join(node.type === "tableRow" ? " | " : "");
}

/** The signed copy of a document: the text without the authoring guidance. */
export function stripGuidance(node: JSONContent): JSONContent {
  if (!node.content) return node;
  return {
    ...node,
    content: node.content
      .filter((c) => c.type !== "guidance")
      // Invisible spacers left by editing never reach the signed copy.
      .map((c) => (c.type === "text" ? { ...c, text: c.text!.replaceAll("\u200B", "") } : stripGuidance(c)))
      .filter((c) => c.type !== "text" || c.text),
  };
}

/** Headings whose section contains no text, image or filled table cell. */
export function emptySections(doc: JSONContent): string[] {
  const hasSubstance = (n: JSONContent): boolean => {
    if (n.type === "guidance") return false;
    if (n.type === "image") return true;
    if (n.type === "tableHeader") return false;
    if (n.type === "text") return Boolean(n.text?.trim());
    return (n.content ?? []).some(hasSubstance);
  };

  const blocks = doc.content ?? [];
  const empty: string[] = [];
  blocks.forEach((block, i) => {
    if (block.type !== "heading") return;
    const level = Number(block.attrs?.level ?? 1);
    let filled = false;
    for (let j = i + 1; j < blocks.length; j++) {
      const next = blocks[j]!;
      if (next.type === "heading" && Number(next.attrs?.level ?? 1) <= level) break;
      if (next.type !== "heading" && hasSubstance(next)) filled = true;
    }
    if (!filled) empty.push(textOf(block));
  });
  return empty;
}

/** True while any suggested change is still waiting to be accepted or rejected. */
export function hasSuggestions(node: JSONContent): boolean {
  return Boolean(node.marks?.some((m) => SUGGESTION_MARKS.includes(m.type))) || (node.content ?? []).some(hasSuggestions);
}

/** A picture hosted elsewhere could be swapped after signing. */
export function hasOutsideImages(node: JSONContent): boolean {
  if (node.type === "image" && !/^\/api\/assets\/[0-9a-f-]{36}$/.test(String(node.attrs?.src))) return true;
  return (node.content ?? []).some(hasOutsideImages);
}
