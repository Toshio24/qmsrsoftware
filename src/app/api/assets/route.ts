import crypto from "node:crypto";
import { db } from "@/lib/server/db";
import { getSession } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/server/audit";
import { AuditAction } from "@/generated/prisma/enums";
import { canEdit } from "@/lib/domain/roles";

/** Vercel rejects request bodies over 4.5 MB, so stay under it. */
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(request: Request) {
  const user = await getSession();
  if (!user || user.forcePasswordReset || !canEdit(user.role)) return Response.json({ error: "Not allowed." }, { status: 403 });
  // Uploads must come from this site.
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host")) {
    return Response.json({ error: "Not allowed." }, { status: 403 });
  }

  // The form wrapper adds a little to the file itself.
  if (Number(request.headers.get("content-length")) > MAX_BYTES + 64 * 1024) {
    return Response.json({ error: "Files are limited to 4 MB. Link larger files instead." }, { status: 413 });
  }
  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "No file received." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "Files are limited to 4 MB. Link larger files instead." }, { status: 413 });
  }

  const data = Buffer.from(await file.arrayBuffer());
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");
  const asset = await db.$transaction(async (tx) => {
    const created = await tx.asset.create({
      data: {
        filename: file.name.slice(0, 200) || "file",
        mimeType: file.type || "application/octet-stream",
        size: data.length,
        sha256,
        data,
        createdById: user.id,
      },
      select: { id: true, filename: true },
    });
    await writeAuditLog(tx, {
      entityType: "Asset",
      entityId: created.id,
      action: AuditAction.ATTACHMENT_ADD,
      actor: user,
      afterState: { filename: created.filename, size: data.length, sha256 },
    });
    return created;
  });

  return Response.json({ url: `/api/assets/${asset.id}`, filename: asset.filename });
}
