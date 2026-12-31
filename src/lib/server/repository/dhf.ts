import "server-only";
import { db } from "@/lib/server/db";
import { ItemType } from "@/generated/prisma/enums";
import { revisionLabel } from "@/lib/ddf/catalog";
import { getItemTypeConfig } from "@/lib/domain/itemTypes";

/** Design-control record types that sit alongside the documents. */
const DHF_SECTION_TYPES: ItemType[] = [
  ItemType.USER_NEED,
  ItemType.DESIGN_INPUT,
  ItemType.DESIGN_OUTPUT,
  ItemType.VERIFICATION_TEST,
  ItemType.VALIDATION_TEST,
];

export type DhfRow = {
  id: string;
  humanCode: string;
  title: string;
  status: string;
  versionNumber: string;
};

export type DhfSection = {
  itemType: ItemType | "DOCUMENT";
  label: string;
  items: DhfRow[];
};

/** One section per design-control record type, each item's current status
 * and version — a compiled index into the Design History File, not a dump
 * of every field (use the item's own page/export for full detail). A Design
 * History File is inherently per-device, so `productId` restricts this to
 * one product. */
export async function getDhfSections(productId?: string): Promise<DhfSection[]> {
  const items = await db.traceItem.findMany({
    where: { itemType: { in: DHF_SECTION_TYPES }, ...(productId ? { productId } : {}) },
    orderBy: { humanCode: "asc" },
  });

  const byType = new Map<ItemType, typeof items>();
  for (const item of items) {
    const bucket = byType.get(item.itemType);
    if (bucket) bucket.push(item);
    else byType.set(item.itemType, [item]);
  }

  const documents = await db.document.findMany({
    where: productId ? { OR: [{ productId }, { productId: null, traceItemId: null }] } : {},
    orderBy: { code: "asc" },
  });
  const documentSection: DhfSection = {
    itemType: "DOCUMENT",
    label: "Controlled documents",
    items: documents.map((d) => ({
      id: d.id,
      humanCode: d.code,
      title: d.title,
      status: d.status,
      versionNumber: revisionLabel(d.revisionNumber),
    })),
  };

  const records: DhfSection[] = DHF_SECTION_TYPES.map((itemType) => ({
    itemType,
    label: getItemTypeConfig(itemType).pluralLabel,
    items: (byType.get(itemType) ?? []).map((i) => ({
      id: i.id,
      humanCode: i.humanCode,
      title: i.title,
      status: i.status,
      versionNumber: String(i.currentVersionNo),
    })),
  }));
  return [documentSection, ...records];
}
