import { requireRole } from "@/lib/auth/session";
import { UserRole } from "@/generated/prisma/enums";
import { listProducts } from "@/lib/server/repository/products";
import { ActionForm } from "@/components/action-form";
import { TRAIT_LABELS, type Trait } from "@/lib/ddf/catalog";
import { createProductAction, updateProductAction } from "./actions";

const TRAIT_FIELDS: [string, Trait][] = [
  ["hasHardware", "hardware"],
  ["hasElectrical", "electrical"],
  ["hasSoftware", "software"],
  ["hasPatientContact", "patientContact"],
];

function ProfileFields({ values }: { values?: Record<string, unknown> }) {
  return (
    <>
      <label className="text-sm font-medium">
        Regulatory class
        <input
          name="deviceClass"
          className="input mt-1"
          placeholder="For example: FDA Class II, EU Class IIa"
          defaultValue={(values?.deviceClass as string) ?? ""}
        />
      </label>
      <label className="text-sm font-medium">
        Description and intended use
        <textarea name="description" className="input mt-1 min-h-16" defaultValue={(values?.description as string) ?? ""} />
      </label>
      <fieldset>
        <legend className="label">What kind of device is it?</legend>
        <p className="mb-1 text-xs text-muted">Decides which roadmap documents apply. You can override each one later.</p>
        <div className="grid gap-1 sm:grid-cols-2">
          {TRAIT_FIELDS.map(([name, trait]) => (
            <label key={name} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={name} defaultChecked={values ? Boolean(values[name]) : name === "hasHardware"} />
              {TRAIT_LABELS[trait]}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export default async function AdminProductsPage() {
  await requireRole([UserRole.ADMIN, UserRole.QA]);
  const products = await listProducts();

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="page-title">Products</h1>
        <p className="mt-1 text-sm text-muted">
          Each product has its own Design Development File and design-control records. Quality operations are shared.
        </p>
      </div>

      {products.map((product) => (
        <details key={product.id} className="panel">
          <summary className="flex cursor-pointer gap-3 px-4 py-3 text-sm">
            <span className="font-semibold">{product.name}</span>
            <span className="font-mono text-muted">{product.code}</span>
            <span className="ml-auto text-muted">{product.deviceClass}</span>
          </summary>
          <ActionForm
            action={updateProductAction.bind(null, product.id)}
            submit="Save changes"
            done="Saved."
            className="border-t border-line p-4"
          >
            <ProfileFields values={product} />
          </ActionForm>
        </details>
      ))}

      <details className="panel" open={products.length === 0}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Add a product</summary>
        <ActionForm action={createProductAction} submit="Create product" className="border-t border-line p-4">
          <label className="text-sm font-medium">
            Product name
            <input name="name" required maxLength={100} className="input mt-1" />
          </label>
          <label className="text-sm font-medium">
            Short code, used in document numbers (cannot be changed later)
            <input name="code" required minLength={2} maxLength={8} pattern="[A-Za-z0-9]+" className="input mt-1 uppercase" />
          </label>
          <ProfileFields />
        </ActionForm>
      </details>
    </div>
  );
}
