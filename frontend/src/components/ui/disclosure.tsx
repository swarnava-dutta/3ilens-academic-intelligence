"use client";

import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { focusRing } from "./styles";

/** The one disclosure row: a left chevron that turns down when open, 44 px tall below 640 px. */
const row =
  "flex min-h-11 min-w-0 cursor-pointer list-none items-center gap-1.5 rounded-control py-1.5 text-left text-dense font-semibold text-heading " +
  "transition-colors duration-150 ease-out hover:text-primary sm:min-h-9 [&::-webkit-details-marker]:hidden " +
  focusRing;
const chevron = "size-4 shrink-0 text-kpi-icon transition-transform duration-150 ease-out motion-reduce:transition-none";

/**
 * Inline show/hide section (a native <details>) for optional detail: "Paper details (optional)",
 * "How practice counts", "Read full text". `summary` is the row's text; `children` is shown when open,
 * spaced and padded by the caller. Pass `open` with `onToggle` to open it from code (a #hash).
 */
export function Disclosure({
  summary,
  open,
  onToggle,
  className,
  summaryClassName,
  children,
}: {
  summary: ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  /** On the <details>, e.g. a bordered box with px-3. */
  className?: string;
  /** On the summary row, e.g. a smaller text size. */
  summaryClassName?: string;
  children: ReactNode;
}) {
  return (
    <details open={open} onToggle={onToggle ? (e) => onToggle(e.currentTarget.open) : undefined} className={cn("min-w-0", className)}>
      <summary className={cn(row, summaryClassName)}>
        {/* Direct-child selector, so a closed fold inside an open one keeps its own chevron. */}
        <ChevronRight className={cn(chevron, "[[open]>summary>&]:rotate-90")} strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 break-words">{summary}</span>
      </summary>
      {children}
    </details>
  );
}

/**
 * The same row as a button that shows or hides a region elsewhere ("View all 12 students"):
 * aria-expanded plus aria-controls naming that region.
 */
export function DisclosureButton({
  open,
  onToggle,
  controls,
  className,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  controls: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button type="button" aria-expanded={open} aria-controls={controls} onClick={onToggle} className={cn(row, "max-w-full", className)}>
      <ChevronRight className={cn(chevron, open && "rotate-90")} strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 break-words">{children}</span>
    </button>
  );
}
