import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { link, tapTarget } from "./styles";

export interface Crumb {
  label: ReactNode;
  /** Omit on the last crumb (the current page). */
  href?: string;
}

/**
 * Where a detail page sits ("Tests / NEET mock 3"). Goes above the page title (PageHeader's
 * `breadcrumbs`). The last crumb is the current page (aria-current, not a link). Long labels wrap
 * rather than push the page sideways. On a phone the trail folds to one back link to the nearest
 * parent ("< Tests"), since the current page's name is the title right below it.
 */
export function Breadcrumbs({ items, className }: { items: readonly Crumb[]; className?: string }) {
  const up = items.slice(0, -1).filter((c) => c.href).at(-1);
  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      {up?.href ? (
        <Link href={up.href} className={cn(link, tapTarget, "inline-flex items-center gap-1 text-dense sm:hidden")}>
          <ChevronLeft className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          {up.label}
        </Link>
      ) : null}
      <ol className={cn("flex-wrap items-center gap-x-1 gap-y-0.5 text-dense text-fg-muted", up ? "hidden sm:flex" : "flex")}>
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={i} className="flex min-w-0 items-center gap-1">
              {c.href && !last ? (
                <Link href={c.href} className={cn(link, tapTarget, "break-words")}>
                  {c.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined} className={cn("break-words", last && "text-fg")}>
                  {c.label}
                </span>
              )}
              {!last ? <ChevronRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
