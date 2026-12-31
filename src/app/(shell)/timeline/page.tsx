import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProduct } from "@/lib/auth/currentProduct";
import { canEdit } from "@/lib/domain/roles";
import { listProducts } from "@/lib/server/repository/products";
import { getTimeline, getTimelineChoices } from "@/lib/server/timeline";
import { Gantt } from "@/components/timeline/gantt";
import { cn } from "@/lib/utils";

export default async function TimelinePage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const user = await requireUser();
  const { scope } = await searchParams;
  const current = await getCurrentProduct();
  const product = scope === "all" ? null : current;
  const [data, choices, products] = await Promise.all([getTimeline(product?.id ?? null), getTimelineChoices(), listProducts()]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Timeline</h1>
          <p className="text-sm text-muted">
            {product ? `${product.name}, with company-wide events.` : "Every product and the company."}
          </p>
        </div>
        {current && (
          <nav className="flex gap-1" aria-label="Whose timeline">
            {[
              { href: "/timeline", label: current.name, active: !!product },
              { href: "/timeline?scope=all", label: "All products", active: !product },
            ].map((tab) => (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={tab.active ? "page" : undefined}
                className={cn("btn btn-sm", tab.active ? "btn-primary" : "btn-secondary")}
              >
                {tab.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <Gantt
        key={product?.id ?? "all"}
        events={data.events}
        dependencies={data.dependencies}
        people={choices.people}
        links={choices.links}
        products={products.map((p) => ({ value: p.id, label: p.name }))}
        productId={product?.id ?? null}
        canWrite={canEdit(user.role)}
      />
    </div>
  );
}
