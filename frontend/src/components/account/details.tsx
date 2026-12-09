import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Notice, Tag, focusRing } from "@/components/ui";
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

/** What the demo leaves out, each item one short sentence (the demo's "What to Deprioritize" list). */
export function NotInDemoList({ items }: { items: readonly ReactNode[] }) {
  const remaining = items.slice(4);
  const listClass = "list-disc space-y-1.5 pl-5 text-dense leading-[1.45] text-fg marker:text-warning";
  return (
    <Notice tone="warn">
      <ul className={listClass}>
        {items.slice(0, 4).map((item, i) => (
          <li key={i} className="[overflow-wrap:anywhere]">{item}</li>
        ))}
      </ul>
      {remaining.length ? (
        <details className="group mt-2 min-w-0 border-t border-warning/20 pt-1">
          <summary className={cn("flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control text-dense font-semibold text-heading hover:text-primary sm:min-h-9 [&::-webkit-details-marker]:hidden", focusRing)}>
            <ChevronRight className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" strokeWidth={1.75} aria-hidden />
            <span className="whitespace-nowrap">More limitations</span>
            <Tag tone="warn">{remaining.length}</Tag>
          </summary>
          <ul className={cn(listClass, "pt-1")}>
            {remaining.map((item, i) => (
              <li key={i} className="[overflow-wrap:anywhere]">{item}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </Notice>
  );
}
