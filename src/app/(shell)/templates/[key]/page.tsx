import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { UserRole } from "@/generated/prisma/enums";
import { catalogByKey } from "@/lib/ddf/catalog";
import { getTemplate } from "@/lib/server/documents/repository";
import { TemplateEditor } from "./template-editor";

export default async function TemplatePage({ params }: { params: Promise<{ key: string }> }) {
  await requireRole([UserRole.ADMIN, UserRole.QA]);
  const { key } = await params;
  const entry = catalogByKey.get(key);
  if (!entry) notFound();

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3">
      <div>
        <Link href="/templates" className="link text-sm">
          All templates
        </Link>
        <h1 className="page-title mt-1">Template: {entry.title}</h1>
      </div>
      <TemplateEditor catalogKey={key} content={await getTemplate(key)} />
    </div>
  );
}
