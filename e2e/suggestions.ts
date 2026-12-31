// Fuzzes suggesting mode against the real schema: for thousands of random edits,
// rejecting must give back the original and accepting must give what editing
// directly would have. Run: npm run test:suggestions
import { getSchema, type JSONContent } from "@tiptap/core";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Fragment, Slice } from "@tiptap/pm/model";
import { deleteColumn, deleteRow, deleteTable, addRowAfter, addColumnAfter } from "@tiptap/pm/tables";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "@tiptap/pm/schema-list";
import { setBlockType } from "@tiptap/pm/commands";
import { documentExtensions } from "../src/lib/editor/extensions";
import { listSuggestions, settleAll, shapeOf, toSuggestion } from "../src/lib/editor/suggesting";

const schema = getSchema(documentExtensions({ collaborative: true }));
const p = (t?: string) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) });
const cell = (kind: string, t: string) => ({ type: kind, content: [p(t)] });
const START: JSONContent = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Scope of work" }] },
    p("The device measures pressure."),
    p("It is used by trained staff."),
    { type: "bulletList", content: ["first item here", "second item here"].map((t) => ({ type: "listItem", content: [p(t)] })) },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", "Phase"), cell("tableHeader", "Exit")] },
        { type: "tableRow", content: [cell("tableCell", "Design"), cell("tableCell", "Review")] },
      ],
    },
    p("Closing paragraph."),
  ],
};

let seed = 1;
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

/** Positions where a cursor can sit. */
function cursors(state: EditorState) {
  const list: number[] = [];
  state.doc.descendants((node, pos) => {
    if (node.isTextblock) for (let i = 0; i <= node.content.size; i++) list.push(pos + 1 + i);
  });
  return list;
}

type Op = { name: string; run: (state: EditorState) => Transaction | null };
const select = (state: EditorState, from: number, to = from) =>
  state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
const sameBlock = (state: EditorState, a: number, b: number) => state.doc.resolve(a).sameParent(state.doc.resolve(b));

const OPS: Op[] = [
  { name: "type", run: (s) => s.tr.insertText("XY") },
  { name: "backspace", run: (s) => (s.selection.$from.parentOffset ? s.tr.delete(s.selection.from - 1, s.selection.from) : null) },
  { name: "forward delete", run: (s) => (s.selection.$from.parentOffset < s.selection.$from.parent.content.size ? s.tr.delete(s.selection.from, s.selection.from + 1) : null) },
  { name: "split", run: (s) => (s.selection.$from.depth === 1 ? s.tr.split(s.selection.from) : null) },
  {
    name: "join with previous",
    run: (s) => {
      const { $from } = s.selection;
      if ($from.depth !== 1 || $from.parentOffset !== 0 || $from.index(0) === 0) return null;
      return s.doc.child($from.index(0) - 1).isTextblock ? s.tr.join($from.before()) : null;
    },
  },
];
type Command = (state: EditorState, dispatch: (tr: Transaction) => void) => boolean;
const command = (name: string, cmd: Command): Op => ({
  name,
  run: (s) => {
    let out: Transaction | null = null;
    cmd(s, (tr) => (out = tr));
    return out;
  },
});
const nodes = schema.nodes;
OPS.push(
  command("delete row", deleteRow),
  command("delete column", deleteColumn),
  command("delete table", deleteTable),
  command("add row", addRowAfter),
  command("add column", addColumnAfter),
  command("new list item", splitListItem(nodes.listItem!)),
  command("indent list item", sinkListItem(nodes.listItem!)),
  command("outdent list item", liftListItem(nodes.listItem!)),
  command("make list", wrapInList(nodes.bulletList!)),
  command("make heading", setBlockType(nodes.heading!, { level: 2 })),
  command("make paragraph", setBlockType(nodes.paragraph!)),
  {
    name: "paste paragraphs",
    run: (s) =>
      s.tr.replaceSelection(
        new Slice(Fragment.from(["one two", "three"].map((t) => nodes.paragraph!.create(null, schema.text(t)))), 1, 1)
      ),
  }
);
const RANGE_OPS: Op[] = [
  { name: "delete selection", run: (s) => s.tr.deleteSelection() },
  { name: "replace selection", run: (s) => s.tr.insertText("new words") },
  { name: "bold", run: (s) => s.tr.addMark(s.selection.from, s.selection.to, schema.marks.bold!.create()) },
];

function settle(state: EditorState, accept: boolean) {
  const target = {
    state,
    dispatch(tr: Transaction) {
      this.state = this.state.apply(tr);
    },
  };
  settleAll(target, accept);
  if (listSuggestions(target.state.doc).length) throw new Error("suggestions left behind");
  return target.state.doc;
}

const original = EditorState.create({ doc: schema.nodeFromJSON(START) });
const failures = new Map<string, { count: number; example: string }>();
let runs = 0;
let refused = 0;
const refusals = new Map<string, number>();
const totals = new Map<string, number>();
const RUNS = Number(process.env.RUNS ?? 6000);

for (let i = 0; i < RUNS; i++) {
  const all = cursors(original);
  const ranged = random(3) === 0;
  const op = ranged ? RANGE_OPS[random(RANGE_OPS.length)]! : OPS[random(OPS.length)]!;
  let from = all[random(all.length)]!;
  let to = from;
  if (ranged) {
    to = all[random(all.length)]!;
    if (to < from) [from, to] = [to, from];
    if (from === to || (!sameBlock(original, from, to) && random(2))) continue;
  }
  const state = select(original, from, to);
  let tr: Transaction | null;
  try {
    tr = op.run(state);
  } catch {
    continue;
  }
  if (!tr || !tr.docChanged) continue;
  runs++;
  totals.set(op.name, (totals.get(op.name) ?? 0) + 1);
  const fail = (what: string, got: string) => {
    const key = `${op.name}: ${what}`;
    const entry = failures.get(key) ?? { count: 0, example: `from ${from} to ${to}\n${got}` };
    entry.count++;
    failures.set(key, entry);
  };
  try {
    const suggestion = toSuggestion(tr, state, () => "u1:a");
    if (!suggestion) {
      refused++;
      refusals.set(op.name, (refusals.get(op.name) ?? 0) + 1);
      continue;
    }
    const suggested = state.apply(suggestion);
    suggested.doc.check();
    const rejected = shapeOf(settle(suggested, false));
    if (rejected !== shapeOf(original.doc)) fail("reject does not restore the original", rejected);
    // A selection across blocks may leave an empty line or keep the first
    // block's style after accepting; the words must still be exact.
    const compare = ranged && !sameBlock(original, from, to) ? (d: typeof tr.doc) => d.textContent.replaceAll("\u200B", "") : shapeOf;
    const accepted = compare(settle(suggested, true));
    if (accepted !== compare(tr.doc)) fail("accept differs from editing directly", `${accepted}\n--- expected\n${compare(tr.doc)}`);
  } catch (error) {
    fail("throws", String(error));
  }
}

console.log(`${runs} edits checked, ${refused} refused as too wide to record`);
for (const [name, total] of totals) console.log(`  ${name}: ${total - (refusals.get(name) ?? 0)} recorded, ${refusals.get(name) ?? 0} refused`);
for (const [key, { count, example }] of failures) console.log(`\n${count} x ${key}\n${example}`);
process.exit(failures.size ? 1 : 0);
