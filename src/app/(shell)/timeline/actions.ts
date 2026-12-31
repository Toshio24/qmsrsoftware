"use server";

import { revalidatePath } from "next/cache";
import { requireUser, type SessionUser } from "@/lib/auth/session";
import { canEdit } from "@/lib/domain/roles";
import * as timeline from "@/lib/server/timeline";

async function write(work: (user: SessionUser) => Promise<timeline.Outcome>): Promise<timeline.Outcome> {
  const user = await requireUser();
  if (!canEdit(user.role)) return { error: "Your role is read only." };
  const outcome = await work(user);
  revalidatePath("/timeline");
  return outcome;
}

export async function saveEventAction(id: string | null, input: timeline.EventInput) {
  return write((user) => timeline.saveEvent(id, input, user));
}
export async function moveEventAction(id: string, start: string, end: string) {
  return write((user) => timeline.moveEvent(id, start, end, user));
}
export async function restoreDatesAction(dates: timeline.Dates[]) {
  return write((user) => timeline.restoreDates(dates, user));
}
export async function setRemovedAction(id: string, removed: boolean) {
  return write((user) => timeline.setRemoved(id, removed, user));
}
export async function addDependencyAction(fromId: string, toId: string) {
  return write((user) => timeline.addDependency(fromId, toId, user));
}
export async function removeDependencyAction(id: string) {
  return write((user) => timeline.removeDependency(id, user));
}
export async function saveBaselineAction(productId: string | null) {
  return write((user) => timeline.saveBaseline(productId, user));
}
