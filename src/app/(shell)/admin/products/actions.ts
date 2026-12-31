"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { setCurrentProductId } from "@/lib/auth/currentProduct";
import { UserRole } from "@/generated/prisma/enums";
import { createProduct, updateProduct } from "@/lib/server/repository/products";
import type { FormState } from "@/app/(shell)/documents/actions";

function read(form: FormData) {
  const text = (key: string) => String(form.get(key) ?? "").trim();
  return {
    name: text("name"),
    code: text("code").toUpperCase(),
    description: text("description"),
    deviceClass: text("deviceClass"),
    hasHardware: form.has("hasHardware"),
    hasElectrical: form.has("hasElectrical"),
    hasSoftware: form.has("hasSoftware"),
    hasPatientContact: form.has("hasPatientContact"),
  };
}

export async function createProductAction(_prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireRole([UserRole.ADMIN, UserRole.QA]);
  const result = await createProduct(read(form), actor);
  if (!result.success) return { error: result.error };
  await setCurrentProductId(result.id!);
  revalidatePath("/", "layout");
  redirect("/design-file");
}

export async function updateProductAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const actor = await requireRole([UserRole.ADMIN, UserRole.QA]);
  const { name, code, ...input } = read(form);
  void name;
  void code;
  const result = await updateProduct(id, input, actor);
  if (!result.success) return { error: result.error };
  revalidatePath("/", "layout");
  return {};
}
