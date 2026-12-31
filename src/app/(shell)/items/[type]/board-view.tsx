"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { manualStatusChoices, statusLabel } from "@/lib/domain/statusRules";
import { cn } from "@/lib/utils";
import type { ItemStatus } from "@/generated/prisma/enums";
import { moveCardAction } from "./board-actions";

type Card = { id: string; code: string; title: string; status: ItemStatus };

const ALWAYS: ItemStatus[] = ["DRAFT", "IN_REVIEW", "APPROVED", "EFFECTIVE", "OBSOLETE"];
const ORDER: ItemStatus[] = ["DRAFT", "IN_REVIEW", "APPROVED", "EFFECTIVE", "REJECTED", "OBSOLETE", "RETIRED"];

export function BoardView({
  slug,
  cards,
  canWrite,
  showRetired,
}: {
  slug: string;
  cards: Card[];
  canWrite: boolean;
  showRetired: boolean;
}) {
  const router = useRouter();
  const [over, setOver] = useState<ItemStatus | null>(null);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const columns = ORDER.filter(
    (s) => ALWAYS.includes(s) || (s === "RETIRED" && showRetired) || cards.some((c) => c.status === s)
  );

  const move = (id: string, status: ItemStatus) => {
    if (cards.find((c) => c.id === id)?.status === status) return;
    start(async () => {
      setError((await moveCardAction(slug, id, status)).error);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted">
        {canWrite
          ? "Drag a card to change its status, or use the menu on the card. Approved and Effective need a signature on the record."
          : "Cards are grouped by status."}
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <div className={cn("flex gap-3 overflow-x-auto pb-2", pending && "opacity-60")}>
        {columns.map((status) => {
          const inColumn = cards.filter((c) => c.status === status);
          return (
            <section
              key={status}
              aria-label={statusLabel(status)}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(status);
              }}
              onDragLeave={() => setOver((o) => (o === status ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData("text/plain");
                if (id && canWrite) move(id, status);
              }}
              className={cn(
                "min-h-48 w-64 shrink-0 grow rounded-lg border border-transparent bg-neutral-100/70 p-2 dark:bg-neutral-900/60",
                over === status && canWrite && "border-accent-600"
              )}
            >
              <h2 className="mb-2 text-xs font-semibold text-muted">
                {statusLabel(status)} ({inColumn.length})
              </h2>
              <ul className="flex flex-col gap-2">
                {inColumn.map((card) => {
                  const choices = manualStatusChoices(card.status);
                  return (
                    <li
                      key={card.id}
                      draggable={canWrite && choices.length > 0}
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", card.id)}
                      className={cn("panel p-2 text-sm", canWrite && choices.length > 0 && "cursor-grab")}
                    >
                      <Link href={`/items/${slug}/${card.id}`} className="block hover:underline">
                        <span className="font-mono text-xs text-muted">{card.code}</span>
                        <span className="line-clamp-3 break-words">{card.title}</span>
                      </Link>
                      {canWrite && choices.length > 0 && (
                        <select
                          aria-label={`Move ${card.code}`}
                          className="input mt-2 w-full text-xs"
                          value=""
                          onChange={(e) => move(card.id, e.target.value as ItemStatus)}
                        >
                          <option value="">Move to…</option>
                          {choices.map((s) => (
                            <option key={s} value={s}>
                              {statusLabel(s)}
                            </option>
                          ))}
                        </select>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
