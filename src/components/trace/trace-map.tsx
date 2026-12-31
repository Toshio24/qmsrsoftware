"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getStraightPath,
  useInternalNode,
  useNodesState,
  useReactFlow,
  BaseEdge,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { chainOf, layout, type MapEdge, type MapNode } from "@/lib/domain/traceMap";
import { linkRules } from "@/lib/domain/linkRules";
import type { ItemType, LinkType } from "@/generated/prisma/enums";
import { connectAction, disconnectAction } from "./actions";

const COLORS: Record<string, string> = {
  USER_NEED: "#7c3aed",
  DESIGN_INPUT: "#2563eb",
  DESIGN_OUTPUT: "#0d9488",
  VERIFICATION_TEST: "#16a34a",
  VALIDATION_TEST: "#65a30d",
  RISK_ITEM: "#ea580c",
  RISK_CONTROL: "#ca8a04",
  DOCUMENT: "#64748b",
  OTHER: "#a855f7",
};
const colorOf = (type: string) => COLORS[type] ?? COLORS.OTHER!;
const MISSING = "#dc2626";

type Dot = Node<{ node: MapNode; dim: boolean; active: boolean; canWrite: boolean }, "dot">;

const SIZE = 22;
const centre = { left: SIZE / 2, top: SIZE / 2 };

function DotNode({ data: { node, dim, active, canWrite } }: NodeProps<Dot>) {
  const gap = node.missing.length > 0;
  return (
    <div
      className={cn("group relative transition-opacity", dim && "opacity-15")}
      style={{ width: SIZE, height: SIZE }}
      title={`${node.code} · ${node.title}`}
    >
      <div
        className={cn("h-full w-full", node.kind === "document" ? "rounded-sm" : "rounded-full", active && "ring-4 ring-neutral-400/50")}
        style={{ background: gap ? MISSING : colorOf(node.type) }}
      />
      <Handle type="target" position={Position.Left} isConnectableStart={false} className="!h-full !w-full !transform-none !rounded-full !border-0 !opacity-0" style={{ left: 0, top: 0 }} />
      <Handle
        type="source"
        position={Position.Right}
        className={cn("!h-3 !w-3 !border-2 !border-white !bg-neutral-700 !opacity-0 dark:!border-neutral-900 dark:!bg-neutral-200", canWrite && "group-hover:!opacity-100")}
        style={canWrite ? { left: SIZE + 2, top: SIZE / 2 } : centre}
        isConnectable={canWrite}
      />
      <div className="pointer-events-none absolute left-1/2 top-full mt-1 w-40 -translate-x-1/2 text-center leading-tight">
        <p className="font-mono text-[10px] font-semibold">{node.code}</p>
        <p className="line-clamp-2 text-[10px] text-muted">{node.title}</p>
        {gap && <p className="text-[10px] font-medium text-red-700 dark:text-red-400">{node.missing.join(" · ")}</p>}
      </div>
    </div>
  );
}

/** A straight line between the middles of two dots. */
function Thread({ id, source, target, style }: EdgeProps) {
  const a = useInternalNode(source);
  const b = useInternalNode(target);
  if (!a || !b) return null;
  const [path] = getStraightPath({
    sourceX: a.internals.positionAbsolute.x + SIZE / 2,
    sourceY: a.internals.positionAbsolute.y + SIZE / 2,
    targetX: b.internals.positionAbsolute.x + SIZE / 2,
    targetY: b.internals.positionAbsolute.y + SIZE / 2,
  });
  return <BaseEdge id={id} path={path} style={style} />;
}

const nodeTypes = { dot: DotNode };
const edgeTypes = { thread: Thread };

type Choice = { from: MapNode; to: MapNode; type: LinkType | "DOCUMENT"; label: string };

/** Every valid way of joining two dots, in either direction. */
function choicesFor(a: MapNode, b: MapNode): Choice[] {
  if (a.kind === "document" || b.kind === "document") {
    return a.kind === b.kind ? [{ from: a, to: b, type: "DOCUMENT", label: "traces to" }] : [];
  }
  const found = [[a, b], [b, a]].flatMap(([from, to]) =>
    linkRules
      .filter((r) => r.sourceTypes.includes(from!.type as ItemType) && r.targetTypes.includes(to!.type as ItemType))
      .map((r) => ({ from: from!, to: to!, type: r.linkType, label: r.label }))
  );
  // "References" fits anything, so it is only offered beside a real relationship in the dragged direction.
  return found.filter((c) => c.type !== "REFERENCES" || c.from === a);
}

type Props = {
  nodes: MapNode[];
  edges: MapEdge[];
  canWrite: boolean;
  /** Show only this type and whatever it connects to. */
  focusType?: string;
  initialSelected?: string;
};

function Inner({ nodes, edges, canWrite, focusType, initialSelected }: Props) {
  const router = useRouter();
  const flow = useReactFlow();
  const [selected, setSelected] = useState<string | null>(initialSelected ?? null);
  const [documents, setDocuments] = useState(!focusType);
  const [onlyGaps, setOnlyGaps] = useState(false);
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<Choice[]>();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const visible = useMemo(() => {
    let list = nodes.filter((n) => documents || n.kind !== "document");
    if (focusType) {
      const own = new Set(list.filter((n) => n.type === focusType).map((n) => n.id));
      const near = new Set(own);
      for (const e of edges) if (own.has(e.from) || own.has(e.to)) near.add(e.from).add(e.to);
      list = list.filter((n) => near.has(n.id));
    }
    return list;
  }, [nodes, edges, documents, focusType]);
  const ids = useMemo(() => new Set(visible.map((n) => n.id)), [visible]);
  const shownEdges = useMemo(() => edges.filter((e) => ids.has(e.from) && ids.has(e.to)), [edges, ids]);
  const positions = useMemo(() => layout(visible, shownEdges), [visible, shownEdges]);

  const current = visible.find((n) => n.id === selected);
  const needle = query.trim().toLowerCase();
  const lit = useMemo(() => {
    if (current) return chainOf(current.id, visible, shownEdges);
    if (needle) return new Set(visible.filter((n) => `${n.code} ${n.title}`.toLowerCase().includes(needle)).map((n) => n.id));
    if (onlyGaps) return new Set(visible.filter((n) => n.missing.length).map((n) => n.id));
    return null;
  }, [current, visible, shownEdges, needle, onlyGaps]);

  // Dragged dots stay where they were put until the set of dots changes.
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [, , onNodesChange] = useNodesState<Dot>([]);
  const flowNodes: Dot[] = visible.map((node) => ({
    id: node.id,
    type: "dot",
    position: moved[node.id] ?? positions.get(node.id) ?? { x: 0, y: 0 },
    measured: { width: SIZE, height: SIZE },
    data: { node, dim: lit ? !lit.has(node.id) : false, active: node.id === selected, canWrite },
  }));
  const flowEdges: Edge[] = shownEdges.map((e) => {
    const on = !lit || (lit.has(e.from) && lit.has(e.to));
    return {
      id: e.id,
      source: e.from,
      target: e.to,
      type: "thread",
      style: {
        stroke: "#94a3b8",
        strokeWidth: lit && on ? 2.5 : 1.2,
        strokeDasharray: e.kind === "source" ? "4 4" : undefined,
        opacity: on ? 1 : 0.1,
      },
    };
  });

  const join = (choice: Choice) =>
    start(async () => {
      const result = await connectAction(choice.from.id, choice.to.id, choice.type);
      setError(result.error);
      setChoices(undefined);
      router.refresh();
    });
  const onConnect = ({ source, target }: Connection) => {
    const a = visible.find((n) => n.id === source);
    const b = visible.find((n) => n.id === target);
    if (!a || !b || a === b) return;
    const options = choicesFor(a, b);
    setError(
      options.length
        ? undefined
        : a.kind !== b.kind
          ? "A document connects to records through “Sync to trace matrix” on the document."
          : `A ${a.typeLabel} and a ${b.typeLabel} have no relationship.`
    );
    setChoices(options.length ? options : undefined);
  };

  const gaps = visible.filter((n) => n.missing.length);
  const types = [...new Map(visible.map((n) => [n.type, n.typeLabel])).entries()];
  const connections = current ? shownEdges.filter((e) => e.from === current.id || e.to === current.id) : [];
  const nameOf = (id: string) => visible.find((n) => n.id === id);
  const select = (id: string | null) => {
    setSelected(id);
    setError(undefined);
    if (!id) return;
    // The details panel narrows the map, so bring the chain back into view once it has.
    const chain = [...chainOf(id, visible, shownEdges)].map((nodeId) => ({ id: nodeId }));
    setTimeout(() => void flow.fitView({ nodes: chain, padding: 0.25, minZoom: 0.45, maxZoom: 1.3, duration: 250 }), 60);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <input
          className="input w-56"
          aria-label="Find on the map"
          placeholder="Find a number or words"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            select(null);
          }}
        />
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={documents} onChange={(e) => setDocuments(e.target.checked)} />
          Documents
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={onlyGaps}
            onChange={(e) => {
              setOnlyGaps(e.target.checked);
              select(null);
            }}
          />
          Highlight gaps
        </label>
        <span className={cn("badge", gaps.length ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300" : "border border-line text-muted")}>
          {gaps.length} {gaps.length === 1 ? "record has" : "records have"} gaps
        </span>
        <ul className="ml-auto flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Legend">
          {types.map(([type, label]) => (
            <li key={type} className="flex items-center gap-1">
              <span className={cn("h-2.5 w-2.5", type === "DOCUMENT" ? "rounded-[2px]" : "rounded-full")} style={{ background: colorOf(type) }} />
              {label}
            </li>
          ))}
          <li className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: MISSING }} />
            Missing something
          </li>
        </ul>
      </div>
      <p className="text-xs text-muted">
        Click a dot to light up its whole chain. {canWrite && "Hover a dot and drag from the small handle onto another to link them. "}
        Drag dots to rearrange; scroll to zoom.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      {choices && (
        <div className="panel flex flex-wrap items-center gap-2 p-2 text-sm">
          <span>Link them as:</span>
          {choices.map((c) => (
            <button key={c.type + c.from.id} type="button" className="btn btn-secondary btn-sm" disabled={pending} onClick={() => join(c)}>
              {c.from.code} {c.label} {c.to.code}
            </button>
          ))}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setChoices(undefined)}>
            Cancel
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="h-[68vh] min-h-[420px] min-w-0 flex-1 rounded-lg border border-line">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={(changes) => {
              onNodesChange(changes);
              for (const c of changes) {
                if (c.type === "position" && c.position) setMoved((m) => ({ ...m, [c.id]: c.position! }));
              }
            }}
            onConnect={onConnect}
            onNodeClick={(_, node) => select(node.id)}
            onPaneClick={() => select(null)}
            fitView
            fitViewOptions={{ padding: 0.15, minZoom: 0.45, maxZoom: 1.6 }}
            minZoom={0.1}
            nodesConnectable={canWrite}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        {current && (
          <aside className="panel flex max-h-[68vh] w-full flex-col gap-3 overflow-y-auto p-3 text-sm lg:w-80" aria-label="Details">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">{current.typeLabel} · {current.status}</p>
                <p className="font-mono text-xs font-semibold">{current.code}</p>
                <p className="break-words font-medium">{current.title}</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" aria-label="Close details" onClick={() => select(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {current.missing.map((m) => (
              <p key={m} className="rounded bg-red-100 px-2 py-1 text-red-800 dark:bg-red-900/40 dark:text-red-300">
                {m}
              </p>
            ))}
            <Link href={current.href} className="btn btn-primary self-start">
              Open {current.kind === "document" ? "document" : "record"}
            </Link>
            <dl className="flex flex-col gap-2">
              {current.detail.map((d) => (
                <div key={d.label}>
                  <dt className="text-xs font-semibold text-muted">{d.label}</dt>
                  <dd className="whitespace-pre-wrap break-words">{d.value}</dd>
                </div>
              ))}
            </dl>
            <section>
              <h3 className="text-xs font-semibold text-muted">Connected ({connections.length})</h3>
              <ul className="mt-1 flex flex-col gap-1">
                {connections.map((e) => {
                  const out = e.from === current.id;
                  const other = nameOf(out ? e.to : e.from)!;
                  return (
                    <li key={e.id} className="flex items-start gap-2">
                      <button type="button" className="min-w-0 flex-1 cursor-pointer text-left hover:underline" onClick={() => select(other.id)}>
                        {(out || e.kind === "source") && (
                          <span className="text-xs text-muted">{e.kind === "source" ? (out ? "lists " : "listed in ") : `${e.label} `}</span>
                        )}
                        <span className="font-mono text-xs">{other.code}</span> <span className="break-words">{other.title}</span>
                        {!out && e.kind !== "source" && <span className="text-xs text-muted"> {e.label} this</span>}
                      </button>
                      {canWrite && e.kind !== "source" && (
                        <button
                          type="button"
                          className="link text-xs"
                          disabled={pending}
                          aria-label={`Unlink ${other.code}`}
                          onClick={() => {
                            if (!confirm("Remove this link? The removal is recorded.")) return;
                            start(async () => {
                              setError((await disconnectAction(e.id, e.kind as "trace" | "doc")).error);
                              router.refresh();
                            });
                          }}
                        >
                          Unlink
                        </button>
                      )}
                    </li>
                  );
                })}
                {connections.length === 0 && <li className="text-muted">Nothing is linked to this yet.</li>}
              </ul>
            </section>
            {current.kind === "record" && (
              <section>
                <h3 className="text-xs font-semibold text-muted">Signatures</h3>
                {current.signatures.length === 0 ? (
                  <p className="text-muted">Not signed.</p>
                ) : (
                  <ul>{current.signatures.map((s) => <li key={s}>{s}</li>)}</ul>
                )}
              </section>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

export function TraceMap(props: Props) {
  if (!props.nodes.some((n) => (props.focusType ? n.type === props.focusType : true))) {
    return (
      <div className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-muted dark:border-neutral-700">
        <p className="font-medium text-foreground">The map is empty.</p>
        <p className="mt-1">
          Dots appear as you add records. The quickest way: fill in the tables of a{" "}
          <Link href="/design-file" className="link">Design Development File document</Link>, then press “Sync to trace matrix” on its
          Links tab.
        </p>
      </div>
    );
  }
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}
