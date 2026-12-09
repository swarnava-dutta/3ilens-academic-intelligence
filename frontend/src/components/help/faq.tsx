import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Tag, focusRing } from "@/components/ui";
import { cn } from "@/lib/utils";

export interface FaqItem {
  q: string;
  a: ReactNode;
}

/**
 * Questions and answers as native disclosures (keyboard and screen-reader support come from
 * <details>), split by soft hairlines; two columns from 1100 px.
 */
export function Faq({ items }: { items: readonly FaqItem[] }) {
  function question(item: FaqItem) {
    return (
      <details key={item.q} className="group/question min-w-0 border-b border-border-soft py-1 last:border-b-0 min-[1101px]:last:border-b">
        <summary
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-start gap-2 rounded-control py-2 font-semibold leading-normal text-heading hover:text-primary sm:min-h-9 [&::-webkit-details-marker]:hidden",
            focusRing,
          )}
        >
          <ChevronRight
            className="mt-0.5 size-4 shrink-0 text-info transition-transform duration-150 ease-out group-open/question:rotate-90 motion-reduce:transition-none"
            strokeWidth={1.75}
            aria-hidden
          />
          <span className="min-w-0 max-w-[48ch] text-balance [overflow-wrap:anywhere]">{item.q}</span>
        </summary>
        <div className="pb-2 pl-6 text-dense leading-[1.5] text-fg [overflow-wrap:anywhere]">{item.a}</div>
      </details>
    );
  }

  const remaining = items.slice(4);
  return (
    <div className="-my-1 w-full min-w-0">
      <div className="grid min-w-0 gap-x-6 min-[1101px]:grid-cols-2">{items.slice(0, 4).map(question)}</div>
      {remaining.length ? (
        <details className="group/more mt-2 min-w-0 border-t border-border-soft pt-1">
          <summary className={cn("flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control text-dense font-semibold text-heading hover:text-primary sm:min-h-9 [&::-webkit-details-marker]:hidden", focusRing)}>
            <ChevronRight className="size-4 shrink-0 text-info transition-transform duration-150 group-open/more:rotate-90 motion-reduce:transition-none" strokeWidth={1.75} aria-hidden />
            <span className="whitespace-nowrap">More questions</span>
            <Tag>{remaining.length}</Tag>
          </summary>
          <div className="grid min-w-0 gap-x-6 min-[1101px]:grid-cols-2">{remaining.map(question)}</div>
        </details>
      ) : null}
    </div>
  );
}
