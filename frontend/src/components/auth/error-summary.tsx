"use client";

import { CircleAlert } from "lucide-react";
import { useId, type MouseEvent, type ReactNode, type Ref } from "react";
import { cn } from "@/lib/utils";

export interface SummaryItem {
  /** Id of the field the message is about; its link moves focus there. */
  fieldId?: string;
  message: string;
}

function focusField(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  event.preventDefault();
  el.focus();
  if (el instanceof HTMLInputElement && el.value) el.select();
}

/**
 * What stopped a form, shown above its fields after a failed submit. The form moves focus here
 * (`ref`, tabIndex -1), so a screen reader reads the title and the list once (no role="alert" on top,
 * which would read it twice); each item links to its field, which also shows the message under
 * itself. A danger stripe on a tint (the app's notice look), and the standard focus ring. Below 640 px each link is a
 * 44 px touch target (the rows stack with no gap; the 22 px text sits in the middle).
 */
export function ErrorSummary({
  title,
  items,
  children,
  className,
  ref,
}: {
  title: string;
  items: readonly SummaryItem[];
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const titleId = `${useId()}-title`;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      aria-labelledby={titleId}
      className={cn(
        "flex scroll-mt-6 gap-2.5 rounded-control border-l-[3px] border-l-bad-600 bg-bad-50 px-3 py-2.5",
        "auth-rise focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
        className,
      )}
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-bad-700" strokeWidth={1.75} aria-hidden />
      <div className="min-w-0">
        <h2 id={titleId} className="text-sm/5 font-bold text-bad-700">
          {title}
        </h2>
        <ul className="mt-0.5 space-y-0.5 max-sm:mt-0 max-sm:space-y-0">
          {items.map((item) => (
            <li key={item.fieldId ?? item.message} className="text-dense/[22px]">
              {item.fieldId ? (
                <a
                  href={`#${item.fieldId}`}
                  onClick={(event) => focusField(event, item.fieldId!)}
                  className="rounded-tag text-bad-700 underline decoration-bad-600/45 underline-offset-[3px] transition-colors duration-150 ease-out hover:decoration-current focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
                >
                  {item.message}
                </a>
              ) : (
                <span className="text-bad-700">{item.message}</span>
              )}
            </li>
          ))}
        </ul>
        {children ? <div className="mt-1 text-dense/[22px] text-fg">{children}</div> : null}
      </div>
    </div>
  );
}
