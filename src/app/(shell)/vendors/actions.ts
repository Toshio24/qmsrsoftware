"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { canEdit } from "@/lib/domain/roles";
import { CONTACT_METHODS, CRITERIA, QUESTIONS, VENDOR_KINDS, type VendorKind } from "@/lib/domain/vendors";
import { AUDIT_ITEMS, RATINGS, auditScore } from "@/lib/domain/auditChecklist";
import { isDate } from "@/lib/domain/timeline";
import { unusableReason } from "@/lib/server/repository/usable";
import { SupplierAuditType } from "@/generated/prisma/enums";
import { addAudit, addContact, addVendor, listVendors, saveEvaluation } from "@/lib/server/vendors";
import type { FormState } from "@/app/(shell)/documents/actions";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const isEmail = (value: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value) && value.length <= 254;
const isKind = (value: string): value is VendorKind => Object.hasOwn(VENDOR_KINDS, value);

export async function addVendorAction(_prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const name = text(form, "name");
  const kind = text(form, "kind");
  if (!name) return { error: "Give the vendor a name." };
  if (name.length > 200) return { error: "That name is too long." };
  if (!isKind(kind)) return { error: "Choose what kind of vendor this is." };
  const email = text(form, "email");
  const contactName = text(form, "contactName").slice(0, 200);
  if (email && !isEmail(email)) return { error: "That email address isn't complete." };
  const answers: Record<string, string> = {};
  if (email) answers.email = email;
  if (contactName) answers.contactName = contactName;
  const item = await addVendor(name, kind, answers, actor);
  revalidatePath("/vendors");
  redirect(`/vendors/${item.id}`);
}

export async function saveEvaluationAction(
  id: string,
  baseVersion: number,
  _prev: FormState,
  form: FormData
): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const kind = text(form, "kind");
  if (!isKind(kind)) return { error: "Choose what kind of vendor this is." };

  const scores: Record<string, number> = {};
  for (const { key } of CRITERIA) {
    const score = Number(text(form, `score:${key}`));
    if (Number.isInteger(score) && score >= 1 && score <= 5) scores[key] = score;
  }
  const answers: Record<string, string> = {};
  for (const question of QUESTIONS) {
    const value = text(form, `answer:${question.key}`);
    if (!value) continue;
    if (value.length > 4000) return { error: `"${question.label}" is too long.` };
    if (question.kind === "email" && !isEmail(value)) return { error: "That email address isn't complete." };
    if (question.kind === "date" && !isDate(value)) return { error: `"${question.label}" isn't a date.` };
    if (question.options && !question.options.includes(value)) return { error: `Choose an answer for "${question.label}".` };
    answers[question.key] = value;
  }

  const result = await saveEvaluation(id, { kind, scores, answers }, baseVersion, actor);
  // Refreshing after a refusal would let the next click overwrite the other save.
  if (!result.error) revalidatePath("/vendors", "layout");
  return result;
}

export async function addAuditAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const date = text(form, "auditDate");
  const type = text(form, "auditType") as SupplierAuditType;
  const notes = text(form, "findings");
  if (!isDate(date)) return { error: "Give the date of the audit." };
  if (date > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) return { error: "That date is in the future." };
  if (!Object.values(SupplierAuditType).includes(type)) return { error: "Choose the type of audit." };
  if (notes.length > 4000) return { error: "That summary is too long." };

  const lines = AUDIT_ITEMS.map((item, i) => ({
    item,
    rating: text(form, `rating:${i}`),
    note: text(form, `note:${i}`).slice(0, 500),
  }));
  if (lines.some((l) => !(RATINGS as readonly string[]).includes(l.rating))) {
    return { error: "Answer every line. Use “Not applicable” where one doesn’t apply." };
  }
  const { score, minor, major, verdict } = auditScore(lines.map((l) => l.rating));
  if (score === null) return { error: "At least one line has to apply." };
  // Gaps first, so they are what a reader sees.
  const order = ["Major gap", "Minor gap", "Meets", "Not applicable"];
  const findings = [
    `${verdict}. Score ${score} of 100, ${major} major and ${minor} minor gaps.`,
    ...(notes ? [notes] : []),
    ...[...lines]
      .sort((a, b) => order.indexOf(a.rating) - order.indexOf(b.rating))
      .map((l) => `${l.rating}: ${l.item}${l.note ? ` (${l.note})` : ""}`),
  ].join("\n");
  if ((await listVendors(id)).length === 0) return { error: "Vendor not found." };
  const unusable = await unusableReason(id);
  if (unusable) return { error: unusable };
  await addAudit(
    id,
    { auditDate: new Date(`${date}T00:00:00Z`), auditType: type, findingsSummary: findings, score, correctiveActionRequired: minor + major > 0 },
    actor
  );
  revalidatePath("/vendors", "layout");
  return {};
}

export async function addContactAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireUser();
  if (!canEdit(actor.role)) return { error: "Your role is read only." };
  const date = text(form, "date");
  const method = text(form, "method");
  const summary = text(form, "summary");
  if (!isDate(date)) return { error: "Give the date." };
  if (date > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) return { error: "That date is in the future." };
  if (!CONTACT_METHODS.includes(method)) return { error: "Choose how you were in touch." };
  if (!summary) return { error: "Say what was discussed." };
  if (summary.length > 4000) return { error: "That note is too long." };
  const result = await addContact(id, { date: new Date(`${date}T00:00:00Z`), method, summary }, actor);
  if (!result.error) revalidatePath("/vendors", "layout");
  return result;
}
