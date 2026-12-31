"use server";

import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/auth/session";
import { getItemTypeConfig } from "@/lib/domain/itemTypes";

export type SearchHit = { code: string; title: string; kind: string; href: string };

export async function searchAction(query: string): Promise<SearchHit[]> {
  await requireUser();
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  const contains = { contains: q, mode: "insensitive" as const };

  const [documents, items] = await Promise.all([
    db.document.findMany({
      where: { OR: [{ code: contains }, { title: contains }] },
      take: 10,
      orderBy: { updatedAt: "desc" },
      include: { product: { select: { name: true } } },
    }),
    db.traceItem.findMany({
      where: { OR: [{ humanCode: contains }, { title: contains }] },
      take: 10,
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return [
    ...documents.map((d) => ({
      code: d.code,
      title: d.title,
      kind: d.product?.name ?? "Company",
      href: `/documents/${d.id}`,
    })),
    ...items.map((i) => ({
      code: i.humanCode,
      title: i.title,
      kind: getItemTypeConfig(i.itemType).label,
      href: `/items/${getItemTypeConfig(i.itemType).slug}/${i.id}`,
    })),
  ];
}
