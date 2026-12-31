import { ActionForm } from "@/components/action-form";
import { createDocumentAction } from "@/app/(shell)/documents/actions";

export function CreateDocumentButton({
  catalogKey,
  productId,
  label,
  primary,
}: {
  catalogKey: string;
  productId: string;
  label: string;
  primary?: boolean;
}) {
  return (
    <ActionForm
      action={createDocumentAction}
      submit={label}
      submitClass={primary ? "btn-secondary btn-sm" : "btn-ghost btn-sm"}
      className="items-start gap-1"
    >
      <input type="hidden" name="catalogKey" value={catalogKey} />
      <input type="hidden" name="productId" value={productId} />
    </ActionForm>
  );
}
