import "server-only";
import { db } from "@/lib/server/db";
import { writeAuditLog, type Actor } from "@/lib/server/audit";
import { AuditAction, DocumentStatus } from "@/generated/prisma/enums";
import { dateOf, dayOf, isDate, makesLoop, push, type Span } from "@/lib/domain/timeline";
import { statusLabel } from "@/lib/domain/statusRules";
import { getItemTypeConfig } from "@/lib/domain/itemTypes";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);
const asText = (date: Date) => date.toISOString().slice(0, 10);

export type EventView = Span & {
  productId: string | null;
  lane: string;
  title: string;
  notes: string;
  progress: number;
  ownerId: string | null;
  owner: string | null;
  link: { value: string; label: string; status: string; href: string } | null;
  baselineStart: string | null;
  baselineEnd: string | null;
};

export type EventInput = {
  productId: string | null;
  lane: string;
  title: string;
  notes: string;
  start: string;
  end: string;
  milestone: boolean;
  progress: number;
  ownerId: string | null;
  /** "document:<id>" or "record:<id>". */
  link: string;
};

/** One product's events, or with null every product's and the company's. */
export async function getTimeline(productId: string | null) {
  const events = await db.timelineEvent.findMany({
    // A product's chart shows the company-wide events too, since they constrain it.
    where: { removedAt: null, ...(productId ? { OR: [{ productId }, { productId: null }] } : {}) },
    orderBy: [{ startDate: "asc" }, { title: "asc" }],
    include: { owner: { select: { fullName: true } }, document: true, traceItem: true },
  });
  const ids = events.map((e) => e.id);
  const dependencies = await db.timelineDependency.findMany({
    where: { removedAt: null, fromId: { in: ids }, toId: { in: ids } },
    select: { id: true, fromId: true, toId: true },
  });
  const views: EventView[] = events.map((e) => ({
    id: e.id,
    productId: e.productId,
    lane: e.lane,
    title: e.title,
    notes: e.notes,
    start: asText(e.startDate),
    end: asText(e.endDate),
    milestone: e.milestone,
    progress: e.progress,
    ownerId: e.ownerId,
    owner: e.owner?.fullName ?? null,
    link: e.document
      ? { value: `document:${e.document.id}`, label: `${e.document.code} ${e.document.title}`, status: statusLabel(e.document.status), href: `/documents/${e.document.id}` }
      : e.traceItem
        ? { value: `record:${e.traceItem.id}`, label: `${e.traceItem.humanCode} ${e.traceItem.title}`, status: statusLabel(e.traceItem.status), href: `/items/${getItemTypeConfig(e.traceItem.itemType).slug}/${e.traceItem.id}` }
        : null,
    baselineStart: e.baselineStart ? asText(e.baselineStart) : null,
    baselineEnd: e.baselineEnd ? asText(e.baselineEnd) : null,
  }));
  return { events: views, dependencies };
}

/** Everything an event can be attached to, and who can own it. */
export async function getTimelineChoices() {
  const [people, documents, records] = await Promise.all([
    db.user.findMany({ where: { isActive: true }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
    db.document.findMany({ where: { status: { not: DocumentStatus.OBSOLETE } }, orderBy: { code: "asc" }, select: { id: true, code: true, title: true } }),
    db.traceItem.findMany({ where: { status: { notIn: ["RETIRED", "OBSOLETE"] } }, orderBy: { humanCode: "asc" }, select: { id: true, humanCode: true, title: true } }),
  ]);
  return {
    people: people.map((p) => ({ value: p.id, label: p.fullName })),
    links: [
      ...documents.map((d) => ({ value: `document:${d.id}`, label: `${d.code} ${d.title}` })),
      ...records.map((r) => ({ value: `record:${r.id}`, label: `${r.humanCode} ${r.title}` })),
    ],
  };
}

async function check(tx: Tx, input: EventInput): Promise<string | null> {
  if (!input.title.trim()) return "Give the event a name.";
  if (input.title.length > 200 || input.notes.length > 5000) return "That name or note is too long.";
  if (!input.lane.trim() || input.lane.length > 60) return "Choose a lane.";
  if (!isDate(input.start) || !isDate(input.end)) return "Enter dates between 2000 and 2100.";
  if (!input.milestone && input.end < input.start) return "The end date is before the start date.";
  if (!Number.isInteger(input.progress) || input.progress < 0 || input.progress > 100) return "Progress is a whole number from 0 to 100.";
  if (input.productId && !(await tx.product.findUnique({ where: { id: input.productId } }))) return "Product not found.";
  if (input.ownerId && !(await tx.user.findUnique({ where: { id: input.ownerId } }))) return "Owner not found.";
  const [kind, id] = input.link.split(":");
  if (input.link) {
    const found =
      kind === "document" ? await tx.document.findUnique({ where: { id } }) : kind === "record" ? await tx.traceItem.findUnique({ where: { id } }) : null;
    if (!found) return "The linked document or record wasn't found.";
  }
  return null;
}

const columns = (input: EventInput) => {
  const [kind, id] = input.link.split(":");
  return {
    productId: input.productId,
    lane: input.lane.trim(),
    title: input.title.trim(),
    notes: input.notes.trim(),
    startDate: asDate(input.start),
    endDate: asDate(input.milestone ? input.start : input.end),
    milestone: input.milestone,
    progress: input.progress,
    ownerId: input.ownerId || null,
    documentId: kind === "document" ? id! : null,
    traceItemId: kind === "record" ? id! : null,
  };
};

/** One writer at a time, so cascading moves never interleave. */
const locked = <T>(work: (tx: Tx) => Promise<T>) =>
  db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('timeline'))`;
    return work(tx);
  });

const log = (tx: Tx, actor: Actor, entityId: string, action: AuditAction, before?: object, after?: object) =>
  writeAuditLog(tx, { entityType: "TimelineEvent", entityId, action, actor, beforeState: before as never, afterState: after as never });

/** Where events were before a change, so it can be undone. */
export type Dates = { id: string; start: string; end: string };

async function cascade(tx: Tx, changedId: string, actor: Actor): Promise<Dates[]> {
  const events = await tx.timelineEvent.findMany({ where: { removedAt: null } });
  const spans = events.map((e) => ({ id: e.id, start: asText(e.startDate), end: asText(e.endDate), milestone: e.milestone }));
  const dependencies = await tx.timelineDependency.findMany({ where: { removedAt: null } });
  const before: Dates[] = [];
  for (const moved of push(spans, dependencies, changedId)) {
    const was = spans.find((s) => s.id === moved.id)!;
    before.push({ id: was.id, start: was.start, end: was.end });
    await tx.timelineEvent.update({ where: { id: moved.id }, data: { startDate: asDate(moved.start), endDate: asDate(moved.end) } });
    await log(tx, actor, moved.id, AuditAction.UPDATE, { start: was.start, end: was.end }, { start: moved.start, end: moved.end, pushedBy: changedId });
  }
  return before;
}

/** A dependency also means this event can't start before what it follows. */
async function settle(tx: Tx, id: string, actor: Actor): Promise<Dates[]> {
  const predecessors = await tx.timelineDependency.findMany({ where: { toId: id, removedAt: null, from: { removedAt: null } } });
  const moved = new Map<string, Dates>();
  for (const d of predecessors) for (const m of await cascade(tx, d.fromId, actor)) if (!moved.has(m.id)) moved.set(m.id, m);
  for (const m of await cascade(tx, id, actor)) if (!moved.has(m.id)) moved.set(m.id, m);
  return [...moved.values()];
}

export type Outcome = { error?: string; before?: Dates[]; id?: string; heldBack?: boolean };

export async function saveEvent(id: string | null, input: EventInput, actor: Actor): Promise<Outcome> {
  return locked(async (tx) => {
    const problem = await check(tx, input);
    if (problem) return { error: problem };
    const data = columns(input);
    if (!id) {
      const created = await tx.timelineEvent.create({ data: { ...data, createdById: actor.id } });
      await log(tx, actor, created.id, AuditAction.CREATE, undefined, input);
      return { id: created.id };
    }
    const was = await tx.timelineEvent.findFirst({ where: { id, removedAt: null } });
    if (!was) return { error: "Someone else removed this event." };
    await tx.timelineEvent.update({ where: { id }, data });
    await log(tx, actor, id, AuditAction.UPDATE, was, input);
    const own = { id, start: asText(was.startDate), end: asText(was.endDate) };
    const moved = await settle(tx, id, actor);
    return { id, before: [own, ...moved.filter((m) => m.id !== id)] };
  });
}

/** Drag or stretch. */
export async function moveEvent(id: string, start: string, end: string, actor: Actor): Promise<Outcome> {
  return locked(async (tx) => {
    const was = await tx.timelineEvent.findFirst({ where: { id, removedAt: null } });
    if (!was) return { error: "Someone else removed this event." };
    if (!isDate(start) || !isDate(end) || end < start) return { error: "Those dates don't work." };
    await tx.timelineEvent.update({ where: { id }, data: { startDate: asDate(start), endDate: asDate(was.milestone ? start : end) } });
    const own = { id, start: asText(was.startDate), end: asText(was.endDate) };
    await log(tx, actor, id, AuditAction.UPDATE, own, { start, end });
    const moved = await settle(tx, id, actor);
    const now = await tx.timelineEvent.findUniqueOrThrow({ where: { id } });
    return { before: [own, ...moved.filter((m) => m.id !== id)], heldBack: asText(now.startDate) !== start };
  });
}

export async function restoreDates(dates: Dates[], actor: Actor): Promise<Outcome> {
  return locked(async (tx) => {
    for (const d of dates.slice(0, 500)) {
      if (!isDate(d.start) || !isDate(d.end) || d.end < d.start) continue;
      const was = await tx.timelineEvent.findFirst({ where: { id: d.id, removedAt: null } });
      if (!was) continue;
      await tx.timelineEvent.update({ where: { id: d.id }, data: { startDate: asDate(d.start), endDate: asDate(d.end) } });
      await log(tx, actor, d.id, AuditAction.UPDATE, { start: asText(was.startDate), end: asText(was.endDate) }, { start: d.start, end: d.end, undo: true });
    }
    return {};
  });
}

export async function setRemoved(id: string, removed: boolean, actor: Actor): Promise<Outcome> {
  return locked(async (tx) => {
    const event = await tx.timelineEvent.findUnique({ where: { id } });
    if (!event) return { error: "Event not found." };
    await tx.timelineEvent.update({ where: { id }, data: { removedAt: removed ? new Date() : null } });
    await log(tx, actor, id, AuditAction.UPDATE, { title: event.title, removed: !removed }, { title: event.title, removed });
    return { id };
  });
}

export async function addDependency(fromId: string, toId: string, actor: Actor): Promise<Outcome> {
  return locked(async (tx) => {
    const ends = await tx.timelineEvent.findMany({ where: { id: { in: [fromId, toId] }, removedAt: null } });
    if (fromId === toId || ends.length !== 2) return { error: "Choose two different events." };
    // Links of deleted events count for loops, since a deletion can be undone.
    const live = await tx.timelineDependency.findMany({ where: { removedAt: null } });
    if (live.some((d) => d.fromId === fromId && d.toId === toId)) return { error: "Those two are already linked." };
    if (makesLoop(live, fromId, toId)) return { error: "That would make an event wait on itself." };
    await tx.timelineDependency.create({ data: { fromId, toId } });
    await log(tx, actor, toId, AuditAction.LINK_ADD, undefined, { after: fromId });
    return { before: await settle(tx, toId, actor) };
  });
}

export async function removeDependency(id: string, actor: Actor): Promise<Outcome> {
  return locked(async (tx) => {
    const dependency = await tx.timelineDependency.findFirst({ where: { id, removedAt: null } });
    if (!dependency) return {};
    await tx.timelineDependency.update({ where: { id }, data: { removedAt: new Date() } });
    await log(tx, actor, dependency.toId, AuditAction.LINK_REMOVE, { after: dependency.fromId });
    return {};
  });
}

/** Remembers today's plan, so later slips show against it. */
export async function saveBaseline(productId: string | null, actor: Actor): Promise<Outcome> {
  return locked(async (tx) => {
    const events = await tx.timelineEvent.findMany({ where: { removedAt: null, ...(productId ? { OR: [{ productId }, { productId: null }] } : {}) } });
    for (const e of events) {
      await tx.timelineEvent.update({ where: { id: e.id }, data: { baselineStart: e.startDate, baselineEnd: e.endDate } });
    }
    await log(tx, actor, productId ?? "all", AuditAction.UPDATE, undefined, { baseline: dateOf(dayOf(asText(new Date()))), events: events.length });
    return {};
  });
}
