"use server";

import { notFound, redirect } from "next/navigation";
import { getItemTypeConfigBySlug, isProductScopedType } from "@/lib/domain/itemTypes";
import { parseItemForm } from "@/lib/domain/itemForm";
import { createItem } from "@/lib/server/repository/items";
import { getFolder } from "@/lib/server/repository/folders";
import { addTraceLink } from "@/lib/server/repository/links";
import type { LinkType } from "@/generated/prisma/enums";
import { requireWriter } from "@/lib/auth/session";
import { getProduct } from "@/lib/server/repository/products";
import type { ItemFormState } from "../item-form";

function extractAttachments(formData: FormData) {
  const names = formData.getAll("attachmentName") as string[];
  const urls = formData.getAll("attachmentUrl") as string[];
  return names
    .map((name, i) => ({ name: name.trim(), url: (urls[i] ?? "").trim() }))
    .filter((a) => a.name || a.url);
}

function extractCustomFields(formData: FormData) {
  const labels = formData.getAll("customFieldLabel") as string[];
  const values = formData.getAll("customFieldValue") as string[];
  return labels
    .map((label, i) => ({ label: label.trim(), value: (values[i] ?? "").trim() }))
    .filter((f) => f.label || f.value);
}

export async function createItemAction(
  slug: string,
  folderId: string | null,
  productId: string | null,
  _prevState: ItemFormState,
  formData: FormData
): Promise<ItemFormState> {
  const user = await requireWriter();
  const config = getItemTypeConfigBySlug(slug);
  if (!config) notFound();

  // A folder id from another item type/product (or a stale/bad one) is
  // treated as unfiled rather than erroring — folders are scoped per item
  // type and, for product-scoped types, per product too.
  let targetFolderId: string | null = null;
  if (folderId) {
    const folder = await getFolder(folderId);
    if (folder && folder.itemType === config.type && folder.productId === productId) {
      targetFolderId = folder.id;
    }
  }

  const parsed = parseItemForm(config, formData);
  if (!parsed.success) return { error: parsed.error };

  if (isProductScopedType(config.type) && !productId) {
    return { error: "Add a product first (Admin, Products), then create this record." };
  }

  const attachments = extractAttachments(formData);
  const customFields = extractCustomFields(formData);
  if (attachments.some((a) => !a.name || !a.url)) return { error: "Each attachment needs both a name and a link." };
  if (customFields.some((f) => !f.label || !f.value)) return { error: "Each added field needs both a name and a value." };
  if (attachments.some((a) => a.name.length > 200 || a.url.length > 2000)) return { error: "An attachment name or link is too long." };
  if (customFields.some((f) => f.label.length > 100 || f.value.length > 2000)) return { error: "An added field is too long." };
  if (productId && (!isProductScopedType(config.type) || !(await getProduct(productId)))) return { error: "Product not found." };
  const item = await createItem(
    config.type,
    parsed.data,
    user,
    attachments,
    targetFolderId,
    productId,
    customFields
  );

  const linkType = formData.get("linkType") as LinkType | null;
  const targetItemId = formData.get("targetItemId") as string | null;
  if (linkType && targetItemId) {
    // Best-effort: the item itself was already created successfully, so a
    // failed link (e.g. a race with someone else) shouldn't block the
    // redirect — the user can add it from the item's page instead.
    await addTraceLink(item.id, targetItemId, linkType, user);
  }

  redirect(`/items/${config.slug}/${item.id}`);
}
