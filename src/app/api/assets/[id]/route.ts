import { db } from "@/lib/server/db";
import { getSession } from "@/lib/auth/session";

// Only these may render in the page; everything else downloads. SVG and HTML
// could run script, so they are never shown inline.
const INLINE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"]);

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user || user.forcePasswordReset) return new Response("Sign in required", { status: 401 });
  const asset = await db.asset.findUnique({ where: { id: (await params).id } });
  if (!asset) return new Response("Not found", { status: 404 });

  const inline = INLINE.has(asset.mimeType);
  return new Response(new Uint8Array(asset.data), {
    headers: {
      "Content-Type": inline ? asset.mimeType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(asset.filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
