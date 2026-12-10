import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface Detail {
  term: string;
  value: ReactNode;
  /** One short line under the value (where it comes from, why it cannot change). */
  note?: ReactNode;
}

/**
 * A definition list of facts (profile, institute, preferences): the term on the left from 640 px
 * (above the value on phones, or always when `stacked`), rows split by soft hairlines. Used inside a
 * Panel, never boxed.
 */
export function DetailList({
  items,
  stacked = false,
  className,
}: {
  items: readonly Detail[];
  /** Term above value at every width (a narrow side panel). */
  stacked?: boolean;
  className?: string;
}) {
  return (
    <dl className={cn("min-w-0 divide-y divide-border-soft", className)}>
      {items.map((item) => (
        <div
          key={item.term}
          className={cn(
            "grid min-w-0 gap-0.5 py-2.5 first:pt-0 last:pb-0",
            !stacked && "sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4",
          )}
        >
          <dt className="text-dense font-semibold whitespace-nowrap text-fg-muted">{item.term}</dt>
          <dd className="min-w-0 text-sm leading-relaxed text-heading [overflow-wrap:anywhere]">
            {item.value}
            {item.note ? <span className="mt-0.5 block text-xs text-fg-muted">{item.note}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
