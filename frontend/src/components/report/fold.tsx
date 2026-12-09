"use client";

import { ChevronDown } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { SectionCard } from "./primitives";
import { cn } from "@/lib/utils";
import { OPEN_FOLD_EVENT, currentHash, foldForHash } from "./report-events";
import { scrollMargin } from "./section-nav";

const STORE_KEY = "sair:fold:";

/** True inside a fold's content: sections there are flat (no panel inside a panel). */
const InFold = createContext(false);
/** True inside a FoldGroup: the group is the one bordered panel, its folds are rows split by hairlines. */
const InGroup = createContext(false);

/** Open state kept per viewer; storage can be missing or blocked, so every access is guarded. */
function readStored(id: string): boolean {
  try {
    return window.localStorage.getItem(STORE_KEY + id) === "1";
  } catch {
    return false;
  }
}

function writeStored(id: string, open: boolean): void {
  try {
    if (open) window.localStorage.setItem(STORE_KEY + id, "1");
    else window.localStorage.removeItem(STORE_KEY + id);
  } catch {
    /* private mode or blocked storage: the fold still works, it just is not remembered */
  }
}

function initiallyOpen(id: string): boolean {
  if (typeof window === "undefined") return false;
  return foldForHash(currentHash()) === id || readStored(id);
}

/**
 * Disclosure for "More details": a button (aria-expanded / aria-controls) over a region that
 * expands in 200 ms (no motion under prefers-reduced-motion). The content mounts on first open and
 * stays mounted. Opens on OPEN_FOLD_EVENT with its id and on a matching URL hash (#more-questions,
 * #q-51, #page-3). A closed fold is skipped when printing; an open one prints.
 */
export function Fold({
  id,
  title,
  teaser,
  children,
  className,
}: {
  id: string;
  title: string;
  /** One line under the title: what is inside, with counts. */
  teaser?: ReactNode;
  /** Teacher-only content (the group heading says so; the fold itself carries no badge). */
  faculty?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const grouped = useContext(InGroup);
  const [open, setOpen] = useState(() => initiallyOpen(id));
  const [mounted, setMounted] = useState(open);
  const contentId = `${id}-content`;
  const titleId = `${id}-title`;

  useEffect(() => {
    const onOpen = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) return;
      setMounted(true);
      setOpen(true);
    };
    window.addEventListener(OPEN_FOLD_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_FOLD_EVENT, onOpen);
  }, [id]);

  const toggle = () => {
    const next = !open;
    if (next) setMounted(true);
    setOpen(next);
    writeStored(id, next);
  };

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={cn(
        "min-w-0 bg-surface",
        grouped ? "first:rounded-t-panel last:rounded-b-panel" : "rounded-panel border border-panel-border bg-panel shadow-panel",
        scrollMargin,
        !open && "print:hidden",
        className,
      )}
    >
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={toggle}
          className={cn(
            "flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-150 ease-out hover:bg-sunken print:hidden",
            grouped ? "" : "rounded-panel",
            "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus",
          )}
        >
          <span className="min-w-0 flex-1">
            <span id={titleId} className="block text-sm font-bold text-heading">
              {title}
            </span>
            {teaser ? <span className="mt-0.5 block text-dense text-fg-muted">{teaser}</span> : null}
          </span>
          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-50 text-kpi-icon">
            <ChevronDown
              className={cn(
                "size-4 transition-transform duration-150 ease-out motion-reduce:transition-none",
                open && "rotate-180",
              )}
              strokeWidth={1.75}
            />
          </span>
        </button>
        <span className="sair-print-only px-4 pt-3 text-base font-bold text-heading">{title}</span>
      </h3>
      <div
        id={contentId}
        role="region"
        aria-labelledby={titleId}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          {mounted ? (
            <div className="space-y-5 border-t border-line-soft p-4">
              <InFold value={true}>{children}</InFold>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/**
 * A group of folds under an optional h3 ("Teacher tools") and one line saying who it is for. The
 * group is one bordered panel; its folds are rows split by hairlines, not a stack of cards.
 */
export function FoldGroup({
  title,
  description,
  faculty = false,
  children,
}: {
  title?: string;
  description?: ReactNode;
  faculty?: boolean;
  children: ReactNode;
}) {
  const note = description ?? (faculty ? "Shown in the teacher view only." : null);
  return (
    <div role="group" aria-label={title} className="space-y-2">
      {title ? (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 pt-2 print:hidden">
          <h3 className="text-base font-bold tracking-[-0.02em] text-heading">{title}</h3>
          {note ? <p className="text-dense text-fg-muted">{note}</p> : null}
        </div>
      ) : null}
      <div className="divide-y divide-line-soft rounded-panel border border-panel-border bg-surface shadow-panel">
        <InGroup value={true}>{children}</InGroup>
      </div>
    </div>
  );
}

/**
 * A titled block of report detail. Inside a fold it is flat: an h4 with an optional description and
 * one action, separated from the block above by a hairline. Anywhere else (the processing and review
 * views) it is the bordered panel, `SectionCard`. Same props as `SectionCard`.
 */
export function FoldSection({
  id,
  title,
  description,
  icon,
  action,
  className,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const inFold = useContext(InFold);
  if (!inFold) {
    return (
      <SectionCard id={id} title={title} description={description} icon={icon} action={action} className={className}>
        {children}
      </SectionCard>
    );
  }
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn("min-w-0 border-t border-line-soft pt-4 first:border-t-0 first:pt-0", scrollMargin, className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h4 id={`${id}-title`} className="text-sm font-bold text-heading">
            {title}
          </h4>
          {description ? <div className="mt-0.5 text-dense text-fg-muted">{description}</div> : null}
        </div>
        {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
      </div>
      <div className="mt-3 min-w-0">{children}</div>
    </section>
  );
}
