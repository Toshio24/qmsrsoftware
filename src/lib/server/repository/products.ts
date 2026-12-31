import "server-only";
import { db } from "@/lib/server/db";
import { AuditAction } from "@/generated/prisma/enums";
import { writeAuditLog, type Actor } from "@/lib/server/audit";

export type ProductResult = { success: true; id?: string } | { success: false; error: string };

export async function listProducts() {
  return db.product.findMany({ orderBy: { createdAt: "asc" } });
}

export async function getProduct(id: string) {
  return db.product.findUnique({ where: { id } });
}

/** The default product when no selection cookie is set (or it points at
 * something that no longer exists) — the oldest one, so this is stable. */
export async function getDefaultProduct() {
  return db.product.findFirst({ orderBy: { createdAt: "asc" } });
}

export type ProductInput = {
  name: string;
  code: string;
  description: string;
  deviceClass: string;
  hasHardware: boolean;
  hasElectrical: boolean;
  hasSoftware: boolean;
  hasPatientContact: boolean;
};

function validate(input: ProductInput): string | null {
  if (!input.name.trim()) return "Product name is required.";
  if (input.name.trim().length > 100) return "Keep the product name under 100 characters.";
  if (!/^[A-Z0-9]{2,8}$/.test(input.code)) return "The short code must be 2 to 8 letters or digits.";
  if (input.code === "QMS") return "QMS is reserved for company-wide documents.";
  if (!input.hasHardware && !input.hasElectrical && !input.hasSoftware && !input.hasPatientContact) {
    return "Select at least one device trait.";
  }
  return null;
}

export async function createProduct(input: ProductInput, actor: Actor): Promise<ProductResult> {
  const error = validate(input);
  if (error) return { success: false, error };
  const name = input.name.trim();
  const existing = await db.product.findFirst({
    where: { OR: [{ name: { equals: name, mode: "insensitive" } }, { code: input.code }] },
  });
  if (existing) return { success: false, error: "That name or short code is already used." };

  let product;
  try {
    product = await db.$transaction(async (tx) => {
    const data = { ...input, name };
    const created = await tx.product.create({ data });
    await writeAuditLog(tx, {
      entityType: "Product",
      entityId: created.id,
      action: AuditAction.CREATE,
      actor,
      afterState: data,
    });
    return created;
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return { success: false, error: "That name or short code is already used." };
    throw err;
  }
  return { success: true, id: product.id };
}

/** Traits and classification can change as a device evolves; the code cannot,
 * because document numbers are built from it. */
export async function updateProduct(
  id: string,
  input: Omit<ProductInput, "code" | "name">,
  actor: Actor
): Promise<ProductResult> {
  if (!input.hasHardware && !input.hasElectrical && !input.hasSoftware && !input.hasPatientContact) {
    return { success: false, error: "Select at least one device trait." };
  }
  await db.$transaction(async (tx) => {
    const before = await tx.product.findUniqueOrThrow({ where: { id } });
    await tx.product.update({ where: { id }, data: input });
    await writeAuditLog(tx, {
      entityType: "Product",
      entityId: id,
      action: AuditAction.UPDATE,
      actor,
      beforeState: before,
      afterState: input,
    });
  });
  return { success: true, id };
}
