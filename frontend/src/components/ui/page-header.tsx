"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TopTools, useTopToolsContext } from "@/components/shell/top-tools";

/**
 * Page title on the canvas (not boxed): optional breadcrumbs, the h1, at most one line of
 * description, then the page controls and primary action followed by shell tools when signed in.
 * Tools wrap under the title on phones.
 */
export function PageHeader({
  title,
  greeting,
  description,
  controls,
  primary,
  breadcrumbs,
  className,
}: {
  title: ReactNode;
  /** Optional page-provided greeting, rendered as the title. */
  greeting?: ReactNode;
  description?: ReactNode;
  controls?: ReactNode;
  primary?: ReactNode;
  /** A <Breadcrumbs> above the title on a detail page. */
  breadcrumbs?: ReactNode;
  className?: string;
}) {
  const shell = useTopToolsContext();
  return (
    <header className={cn("mb-[18px]", className)}>
      {breadcrumbs ? <div className="mb-2">{breadcrumbs}</div> : null}
      <div className="flex min-h-[54px] min-w-0 items-start justify-between gap-3 max-[700px]:flex-col max-[700px]:items-stretch">
        <div className="min-w-0">
          <h1 className="max-w-[40ch] text-balance text-title font-bold tracking-[-0.025em] break-words text-heading">{greeting ?? title}</h1>
          {description ? <div className="mt-[3px] text-sm text-fg-muted">{description}</div> : null}
        </div>
        {controls || primary || shell ? (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2.5 pt-1 max-[700px]:justify-start">
            {controls}
            {primary}
            {shell ? <TopTools /> : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}
