import "server-only";
import { db } from "@/lib/server/db";

export function listComments(documentId: string) {
  return db.comment.findMany({
    where: { documentId, parentId: null },
    orderBy: { createdAt: "asc" },
    include: {
      author: { select: { fullName: true } },
      resolvedBy: { select: { fullName: true } },
      replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { fullName: true } } } },
    },
  });
}
