"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Diamond, Plus, Undo2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { dateOf, dayOf, LANES, type Dependency } from "@/lib/domain/timeline";
import type { Dates, EventInput, EventView, Outcome } from "@/lib/server/timeline";
import {
  addDependencyAction,
  moveEventAction,
  removeDependencyAction,
  restoreDatesAction,
  saveBaselineAction,
  saveEventAction,
  setRemovedAction,
} from "@/app/(shell)/timeline/actions";

type Choice = { value: string; label: string };
type Props = {
  events: EventView[];
  dependencies: Dependency[];
  people: Choice[];
  links: Choice[];
  products: Choice[];
  productId: string | null;
  canWrite: boolean;
};

const ZOOMS = { months: { label: "Months", px: 6 }, quarters: { label: "Quarters", px: 2.4 }, years: { label: "Years", px: 0.8 } };
type Zoom = keyof typeof ZOOMS;
const ROW = 34;
const HEAD = 44;
const LABELS = 240;
const COLORS = ["#2563eb", "#ea580c", "#0d9488", "#7c3aed", "#65a30d", "#ca8a04", "#db2777", "#64748b"];
const colorOf = (lane: string) => {
  const known = LANES.indexOf(lane);
  return COLORS[known >= 0 ? known : [...lane].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length]!;
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const nice = (date: string) => `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
const monthStart = (year: number, month: number) => dayOf(new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10));
const todayText = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Header cells covering [from, to): years above, quarters or months below. */
function scale(from: number, to: number, zoom: Zoom) {
  const step = zoom === "months" ? 1 : 3;
  const year = Number(dateOf(from).slice(0, 4));
  const top: { day: number; label: string }[] = [];
  const bottom: { day: number; label: string }[] = [];
  for (let month = 0; monthStart(year, month) < to; month += step) {
    const day = monthStart(year, month);
    const y = year + Math.floor(month / 12);
    if (month % 12 === 0) top.push({ day, label: String(y) });
    bottom.push({ day, label: zoom === "months" ? MONTHS[month % 12]! : `Q${Math.floor((month % 12) / 3) + 1}` });
  }
  return { top, bottom };
}

type Drag = { id: string; mode: "move" | "start" | "end" | "link"; x: number; y: number; delta: number; pointerX: number; pointerY: number };

export function Gantt({ events, dependencies, people, links, products, productId, canWrite }: Props) {
  const router = useRouter();
  const [zoom, setZoom] = useState<Zoom>("quarters");
  const [open, setOpen] = useState<string | "new" | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [error, setError] = useState<string>();
  const [undo, setUndo] = useState<{ label: string; run: () => Promise<Outcome> }>();
  const [today, setToday] = useState("");
  const [pending, start] = useTransition();
  const scroller = useRef<HTMLDivElement>(null);
  const chart = useRef<SVGSVGElement>(null);
  // The viewer's own date, which the server can't know.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setToday(todayText()), []);

  const px = ZOOMS[zoom].px;
  const starts = events.flatMap((e) => [dayOf(e.start), ...(e.baselineStart ? [dayOf(e.baselineStart)] : [])]);
  const ends = events.flatMap((e) => [dayOf(e.end), ...(e.baselineEnd ? [dayOf(e.baselineEnd)] : [])]);
  const anchor = today ? dayOf(today) : starts.length ? Math.min(...starts) : 0;
  const first = Number(dateOf(Math.min(anchor, ...starts)).slice(0, 4));
  const last = Number(dateOf(Math.max(anchor + 365, ...ends)).slice(0, 4));
  const from = monthStart(first, 0);
  const to = monthStart(last + 1, 0);
  const width = (to - from) * px;
  const x = (day: number) => (day - from) * px;

  // Rows: a heading per lane (per product too on the all-products chart), then its events.
  const productName = new Map(products.map((p) => [p.value, p.label]));
  const groupOf = (e: EventView) => (productId ? e.lane : `${e.productId ? (productName.get(e.productId) ?? "Product") : "Company"} · ${e.lane}`);
  const order = (lane: string) => (LANES.indexOf(lane) + 1 || LANES.length + 1);
  const sorted = [...events].sort(
    (a, b) =>
      (productId ? 0 : groupOf(a).split(" · ")[0]!.localeCompare(groupOf(b).split(" · ")[0]!)) ||
      order(a.lane) - order(b.lane) ||
      a.lane.localeCompare(b.lane) ||
      a.start.localeCompare(b.start)
  );
  const rows: ({ group: string } | { event: EventView })[] = [];
  let group = "";
  for (const event of sorted) {
    if (groupOf(event) !== group) rows.push({ group: (group = groupOf(event)) });
    rows.push({ event });
  }
  const rowOf = new Map(rows.flatMap((r, i) => ("event" in r ? [[r.event.id, i] as const] : [])));
  const height = Math.max(rows.length, 6) * ROW;

  /** The dates an event would have if the drag ended now. */
  const shown = (e: EventView) => {
    if (drag?.id !== e.id || drag.mode === "link") return { start: e.start, end: e.end };
    const shift = (date: string) => dateOf(dayOf(date) + drag.delta);
    if (drag.mode === "move") return { start: shift(e.start), end: shift(e.end) };
    if (drag.mode === "start") return { start: shift(e.start) > e.end ? e.end : shift(e.start), end: e.end };
    return { start: e.start, end: shift(e.end) < e.start ? e.start : shift(e.end) };
  };

  // Open the chart a little before today (or before the first event).
  const ready = today !== "";
  useEffect(() => {
    if (ready && scroller.current) scroller.current.scrollLeft = Math.max(0, x(dayOf(todayText())) - 120);
    // Only when the scale changes, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, ready]);

  const run = (work: () => Promise<Outcome>, after?: (outcome: Outcome) => void) =>
    start(async () => {
      const outcome = await work();
      setError(outcome.error);
      if (!outcome.error) after?.(outcome);
      router.refresh();
    });

  const offerUndo = (label: string, before?: Dates[]) =>
    setUndo(before?.length ? { label, run: () => restoreDatesAction(before) } : undefined);
  const pushed = (before?: Dates[], own = 1) => {
    const others = (before?.length ?? 0) - own;
    return others > 0 ? ` ${others} dependent ${others === 1 ? "event" : "events"} moved too.` : "";
  };

  const point = (e: React.PointerEvent) => {
    const box = chart.current!.getBoundingClientRect();
    return { pointerX: e.clientX - box.left, pointerY: e.clientY - box.top };
  };
  const begin = (e: React.PointerEvent, id: string, mode: Drag["mode"]) => {
    if (!canWrite || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    chart.current!.setPointerCapture(e.pointerId);
    setDrag({ id, mode, x: e.clientX, y: e.clientY, delta: 0, ...point(e) });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (drag) setDrag({ ...drag, delta: Math.round((e.clientX - drag.x) / px), ...point(e) });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const event = events.find((v) => v.id === drag.id)!;
    const still = Math.abs(e.clientX - drag.x) < 4 && Math.abs(e.clientY - drag.y) < 4;
    setDrag(null);
    if (drag.mode === "link") {
      const row = rows[Math.floor((point(e).pointerY - HEAD) / ROW)];
      if (row && "event" in row && row.event.id !== event.id) {
        const target = row.event;
        run(
          () => addDependencyAction(event.id, target.id),
          (o) => offerUndo(`“${target.title}” now follows “${event.title}”.${pushed(o.before, 0)}`, o.before)
        );
      }
      return;
    }
    if (still) return setOpen(event.id);
    const next = shown(event);
    if (next.start === event.start && next.end === event.end) return;
    run(
      () => moveEventAction(event.id, next.start, next.end),
      (o) =>
        offerUndo(
          o.heldBack
            ? `“${event.title}” can't start before what it waits for, so it starts right after it.${pushed(o.before)}`
            : `Moved “${event.title}”.${pushed(o.before)}`,
          o.before
        )
    );
  };

  const header = scale(from, to, zoom);
  const late = (e: EventView) => today !== "" && e.end < today && e.progress < 100;
  const current = events.find((e) => e.id === open);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {canWrite && (
          <button type="button" className="btn btn-primary" onClick={() => setOpen("new")}>
            <Plus className="h-4 w-4" />
            Add event
          </button>
        )}
        <div className="flex gap-1" role="group" aria-label="Zoom">
          {Object.entries(ZOOMS).map(([key, z]) => (
            <button
              key={key}
              type="button"
              aria-pressed={zoom === key}
              className={cn("btn btn-sm", zoom === key ? "btn-primary" : "btn-secondary")}
              onClick={() => setZoom(key as Zoom)}
            >
              {z.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => scroller.current?.scrollTo({ left: Math.max(0, x(dayOf(todayText())) - 120), behavior: "smooth" })}
        >
          Today
        </button>
        {canWrite && events.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pending}
            onClick={() => {
              if (confirm("Save today's dates as the plan to compare against? It replaces any earlier baseline.")) {
                run(() => saveBaselineAction(productId), () => setUndo(undefined));
              }
            }}
          >
            Save baseline
          </button>
        )}
        {canWrite && (
          <p className="text-xs text-muted">Drag a bar to move it, its ends to stretch it, its dot onto another bar to link them.</p>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      {undo && (
        <div role="status" className="panel flex items-center gap-3 px-3 py-2 text-sm">
          <span>{undo.label}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pending}
            onClick={() => run(undo.run, () => setUndo(undefined))}
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button type="button" className="btn btn-ghost btn-sm ml-auto" aria-label="Dismiss" onClick={() => setUndo(undefined)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 xl:flex-row">
        <div className="panel min-w-0 flex-1 overflow-hidden">
          {events.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted">
              Nothing planned yet.{canWrite && " Press “Add event” to put the first bar or milestone on the chart."}
            </p>
          ) : (
            <div className="flex">
              <div className="shrink-0 border-r border-line" style={{ width: LABELS }}>
                <div className="border-b border-line" style={{ height: HEAD }} />
                {rows.map((row) =>
                  "group" in row ? (
                    <p key={row.group} className="flex items-center gap-2 truncate px-3 text-xs font-semibold text-muted" style={{ height: ROW }}>
                      {row.group}
                    </p>
                  ) : (
                    <button
                      key={row.event.id}
                      type="button"
                      onClick={() => setOpen(row.event.id)}
                      title={row.event.title}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2 px-3 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800",
                        open === row.event.id && "bg-neutral-100 dark:bg-neutral-800"
                      )}
                      style={{ height: ROW }}
                    >
                      {row.event.milestone && <Diamond className="h-3 w-3 shrink-0" style={{ color: colorOf(row.event.lane) }} />}
                      <span className="truncate">{row.event.title}</span>
                      {late(row.event) && <span className="ml-auto shrink-0 text-xs font-medium text-red-700 dark:text-red-400">Late</span>}
                    </button>
                  )
                )}
              </div>
              <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto">
                <svg
                  ref={chart}
                  width={width}
                  height={HEAD + height}
                  className="block select-none text-xs"
                  aria-label="Gantt chart"
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={() => setDrag(null)}
                >
                  <defs>
                    <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                      <path d="M0 0L8 4L0 8z" fill="#64748b" />
                    </marker>
                  </defs>
                  {rows.map((row, i) =>
                    "group" in row ? (
                      <rect key={row.group} x={0} y={HEAD + i * ROW} width={width} height={ROW} className="fill-neutral-100 dark:fill-neutral-900" />
                    ) : null
                  )}
                  {header.bottom.map((cell) => (
                    <g key={cell.day}>
                      <line x1={x(cell.day)} y1={HEAD / 2} x2={x(cell.day)} y2={HEAD + height} className="stroke-neutral-200 dark:stroke-neutral-800" />
                      {zoom !== "years" && (
                        <text x={x(cell.day) + 4} y={HEAD - 8} className="fill-neutral-500">
                          {cell.label}
                        </text>
                      )}
                    </g>
                  ))}
                  {header.top.map((cell) => (
                    <g key={cell.day}>
                      <line x1={x(cell.day)} y1={0} x2={x(cell.day)} y2={HEAD + height} className="stroke-neutral-300 dark:stroke-neutral-700" />
                      <text x={x(cell.day) + 4} y={16} className="fill-neutral-700 font-semibold dark:fill-neutral-300">
                        {cell.label}
                      </text>
                    </g>
                  ))}
                  <line x1={0} y1={HEAD} x2={width} y2={HEAD} className="stroke-neutral-300 dark:stroke-neutral-700" />
                  {today && <line x1={x(dayOf(today) + 0.5)} y1={HEAD} x2={x(dayOf(today) + 0.5)} y2={HEAD + height} stroke="#dc2626" strokeWidth={1.5} />}

                  {dependencies.map((d) => {
                    const a = events.find((e) => e.id === d.fromId);
                    const b = events.find((e) => e.id === d.toId);
                    if (!a || !b) return null;
                    const ax = x(dayOf(shown(a).end) + (a.milestone ? 0.5 : 1));
                    const bx = x(dayOf(shown(b).start) + (b.milestone ? 0.5 : 0));
                    const ay = HEAD + rowOf.get(a.id)! * ROW + ROW / 2;
                    const by = HEAD + rowOf.get(b.id)! * ROW + ROW / 2;
                    return (
                      <path
                        key={d.id}
                        d={`M${ax} ${ay} h8 V${by - (by > ay ? 12 : -12)} H${bx - 10} V${by} H${bx}`}
                        fill="none"
                        stroke="#64748b"
                        markerEnd="url(#arrow)"
                        pointerEvents="none"
                      />
                    );
                  })}

                  {rows.map((row, i) => {
                    if (!("event" in row)) return null;
                    const e = row.event;
                    const now = shown(e);
                    const color = colorOf(e.lane);
                    const top = HEAD + i * ROW + 8;
                    const left = x(dayOf(now.start));
                    const size = Math.max(x(dayOf(now.end) + 1) - left, 6);
                    const middle = left + px / 2;
                    const right = e.milestone ? middle + 9 : left + size;
                    return (
                      <g key={e.id} className="group" data-event={e.title}>
                        <title>{`${e.title}: ${nice(now.start)}${e.milestone ? "" : ` to ${nice(now.end)}`}${e.owner ? `, ${e.owner}` : ""}`}</title>
                        {e.baselineStart && e.baselineEnd && (e.baselineStart !== now.start || e.baselineEnd !== now.end) && (
                          <rect x={x(dayOf(e.baselineStart))} y={top + 20} width={Math.max(x(dayOf(e.baselineEnd) + 1) - x(dayOf(e.baselineStart)), 6)} height={4} rx={2} className="fill-neutral-400" />
                        )}
                        {e.milestone ? (
                          <path
                            d={`M${middle} ${top}l9 9l-9 9l-9 -9z`}
                            fill={color}
                            stroke={late(e) ? "#dc2626" : "none"}
                            strokeWidth={2}
                            className={canWrite ? "cursor-grab" : "cursor-pointer"}
                            onPointerDown={(ev) => begin(ev, e.id, "move")}
                            onClick={() => !canWrite && setOpen(e.id)}
                          />
                        ) : (
                          <>
                            <rect x={left} y={top} width={size} height={18} rx={4} fill={color} fillOpacity={0.3} stroke={late(e) ? "#dc2626" : color} strokeWidth={late(e) ? 2 : 1} />
                            <rect x={left} y={top} width={(size * e.progress) / 100} height={18} rx={4} fill={color} />
                            <rect
                              data-part="bar"
                              x={left}
                              y={top}
                              width={size}
                              height={18}
                              fill="transparent"
                              className={canWrite ? "cursor-grab" : "cursor-pointer"}
                              onPointerDown={(ev) => begin(ev, e.id, "move")}
                              onClick={() => !canWrite && setOpen(e.id)}
                            />
                            {canWrite && size > 14 && (
                              <>
                                <rect data-part="start" x={left} y={top} width={6} height={18} fill="transparent" className="cursor-ew-resize" onPointerDown={(ev) => begin(ev, e.id, "start")} />
                                <rect data-part="end" x={left + size - 6} y={top} width={6} height={18} fill="transparent" className="cursor-ew-resize" onPointerDown={(ev) => begin(ev, e.id, "end")} />
                              </>
                            )}
                          </>
                        )}
                        {canWrite && (
                          <circle
                            data-part="link"
                            cx={right + 8}
                            cy={top + 9}
                            r={4}
                            className="cursor-crosshair fill-neutral-600 opacity-0 group-hover:opacity-100 dark:fill-neutral-300"
                            onPointerDown={(ev) => begin(ev, e.id, "link")}
                          />
                        )}
                        <text x={right + 16} y={top + 13} pointerEvents="none" className="fill-neutral-500">
                          {e.link ? `${e.link.status} · ` : ""}
                          {e.milestone ? nice(now.start) : e.progress ? `${e.progress}%` : ""}
                        </text>
                      </g>
                    );
                  })}
                  {drag?.mode === "link" && (
                    <line
                      x1={x(dayOf(events.find((e) => e.id === drag.id)!.end) + 1) + 8}
                      y1={HEAD + rowOf.get(drag.id)! * ROW + ROW / 2}
                      x2={drag.pointerX}
                      y2={drag.pointerY}
                      stroke="#64748b"
                      strokeDasharray="4 4"
                      pointerEvents="none"
                    />
                  )}
                </svg>
              </div>
            </div>
          )}
        </div>

        {(open === "new" || current) && (
          <Editor
            key={open}
            event={current}
            events={events}
            dependencies={dependencies}
            people={people}
            links={links}
            products={products}
            productId={productId}
            canWrite={canWrite}
            pending={pending}
            onClose={() => setOpen(null)}
            onSave={(input) =>
              run(
                () => saveEventAction(current?.id ?? null, input),
                (o) => {
                  if (!current) setOpen(o.id ?? null);
                  else offerUndo(`Saved “${input.title}”.${pushed(o.before)}`, o.before);
                }
              )
            }
            onRemove={(event) =>
              run(
                () => setRemovedAction(event.id, true),
                () => {
                  setOpen(null);
                  setUndo({ label: `Deleted “${event.title}”. It stays in the history.`, run: () => setRemovedAction(event.id, false) });
                }
              )
            }
            onLink={(fromId, toId) => run(() => addDependencyAction(fromId, toId), (o) => offerUndo(`Linked.${pushed(o.before, 0)}`, o.before))}
            onUnlink={(id) => run(() => removeDependencyAction(id))}
          />
        )}
      </div>
    </div>
  );
}

function Editor({
  event,
  events,
  dependencies,
  people,
  links,
  products,
  productId,
  canWrite,
  pending,
  onClose,
  onSave,
  onRemove,
  onLink,
  onUnlink,
}: Omit<Props, "events"> & {
  events: EventView[];
  event?: EventView;
  pending: boolean;
  onClose: () => void;
  onSave: (input: EventInput) => void;
  onRemove: (event: EventView) => void;
  onLink: (fromId: string, toId: string) => void;
  onUnlink: (id: string) => void;
}) {
  const [form, setForm] = useState<EventInput>(() => ({
    productId: event ? event.productId : productId,
    lane: event?.lane ?? LANES[0]!,
    title: event?.title ?? "",
    notes: event?.notes ?? "",
    start: event?.start ?? todayText(),
    end: event?.end ?? dateOf(dayOf(todayText()) + 30),
    milestone: event?.milestone ?? false,
    progress: event?.progress ?? 0,
    ownerId: event?.ownerId ?? null,
    link: event?.link?.value ?? "",
  }));
  // Dates can change under an open panel (a drag, a push, an undo).
  const [seen, setSeen] = useState({ start: event?.start, end: event?.end });
  if (event && (seen.start !== event.start || seen.end !== event.end)) {
    setSeen({ start: event.start, end: event.end });
    setForm({ ...form, start: event.start, end: event.end });
  }
  const set = <K extends keyof EventInput>(key: K, value: EventInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const follows = dependencies.filter((d) => d.toId === event?.id);
  const leads = dependencies.filter((d) => d.fromId === event?.id);
  const name = (id: string) => events.find((e) => e.id === id)?.title ?? "another event";
  const slip = event?.baselineEnd ? dayOf(event.end) - dayOf(event.baselineEnd) : 0;

  const field = "flex flex-col gap-1 text-xs font-semibold text-muted";
  const control = "input w-full text-sm font-normal text-foreground";

  return (
    <aside className="panel flex w-full shrink-0 flex-col gap-3 p-3 text-sm xl:w-80" aria-label="Event">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{event ? "Event" : "New event"}</h2>
        <button type="button" className="btn btn-ghost btn-sm" aria-label="Close" onClick={onClose}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(form);
        }}
      >
        <fieldset disabled={!canWrite} className="flex flex-col gap-3">
          <label className={field}>
            Name
            <input className={control} required maxLength={200} value={form.title} onChange={(e) => set("title", e.target.value)} autoFocus={!event} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.milestone} onChange={(e) => set("milestone", e.target.checked)} />
            Milestone (a single date)
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className={field}>
              {form.milestone ? "Date" : "Start"}
              <input type="date" className={control} required value={form.start} onChange={(e) => set("start", e.target.value)} />
            </label>
            {!form.milestone && (
              <label className={field}>
                End
                <input type="date" className={control} required min={form.start} value={form.end} onChange={(e) => set("end", e.target.value)} />
              </label>
            )}
          </div>
          {slip !== 0 && (
            <p className={cn("text-xs", slip > 0 ? "text-red-700 dark:text-red-400" : "text-muted")}>
              {Math.abs(slip)} {Math.abs(slip) === 1 ? "day" : "days"} {slip > 0 ? "later" : "earlier"} than the baseline ({nice(event!.baselineEnd!)}).
            </p>
          )}
          <label className={field}>
            Lane
            <input className={control} required maxLength={60} list="lanes" value={form.lane} onChange={(e) => set("lane", e.target.value)} />
            <datalist id="lanes">
              {[...new Set([...LANES, ...events.map((e) => e.lane)])].map((lane) => (
                <option key={lane} value={lane} />
              ))}
            </datalist>
          </label>
          <label className={field}>
            Belongs to
            <select className={control} value={form.productId ?? ""} onChange={(e) => set("productId", e.target.value || null)}>
              <option value="">Company-wide</option>
              {products.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <label className={field}>
              Owner
              <select className={control} value={form.ownerId ?? ""} onChange={(e) => set("ownerId", e.target.value || null)}>
                <option value="">No one yet</option>
                {people.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={field}>
              % done
              <input type="number" min={0} max={100} step={1} className={control} value={form.progress} onChange={(e) => set("progress", Number(e.target.value))} />
            </label>
          </div>
          <label className={field}>
            Linked document or record
            <select className={control} value={form.link} onChange={(e) => set("link", e.target.value)}>
              <option value="">None</option>
              {links.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label className={field}>
            Notes
            <textarea className={control} rows={3} maxLength={5000} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </label>
        </fieldset>
        {event?.link && (
          <Link href={event.link.href} className="link">
            Open linked item ({event.link.status})
          </Link>
        )}
        {canWrite && (
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Saving…" : event ? "Save" : "Add to timeline"}
            </button>
            {event && (
              <button type="button" className="btn btn-danger ml-auto" disabled={pending} onClick={() => onRemove(event)}>
                Delete
              </button>
            )}
          </div>
        )}
      </form>

      {event && (
        <section className="flex flex-col gap-1 border-t border-line pt-3">
          <h3 className="text-xs font-semibold text-muted">Starts after</h3>
          {follows.map((d) => (
            <p key={d.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{name(d.fromId)}</span>
              {canWrite && (
                <button type="button" className="link text-xs" aria-label={`Unlink ${name(d.fromId)}`} disabled={pending} onClick={() => onUnlink(d.id)}>
                  Unlink
                </button>
              )}
            </p>
          ))}
          {canWrite && (
            <select className={control} aria-label="Add something this starts after" value="" onChange={(e) => e.target.value && onLink(e.target.value, event.id)}>
              <option value="">Add an event it waits for…</option>
              {events
                .filter((e) => e.id !== event.id && !follows.some((d) => d.fromId === e.id))
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
            </select>
          )}
          {leads.length > 0 && (
            <p className="text-xs text-muted">Leads to: {leads.map((d) => name(d.toId)).join(", ")}</p>
          )}
        </section>
      )}
    </aside>
  );
}
