import { CircleX, LoaderCircle } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { btn, panel } from "./styles";

/**
 * Empty state inside a panel, left-aligned: what is missing and the next step ("No sheets graded for
 * NEET-A yet." with "Go to Intake"). No illustration and no big icon.
 */
export function EmptyState({
  title,
  body,
  action,
  className,
}: {
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(panel, "p-3 sm:p-4", className)}>
      <p className="text-sm font-bold text-heading">{title}</p>
      {body ? <div className="mt-1 text-sm text-fg-muted">{body}</div> : null}
      {action ? <div className="mt-3 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

/**
 * Error state: what failed, a "Try again" button, and the raw error text in a "Details"
 * disclosure. No full red box.
 */
export function ErrorState({
  what,
  onRetry,
  retrying = false,
  detail,
  hint,
  className,
}: {
  /** "Could not load the AI provider status." */
  what: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  /** Raw error text, shown under "Details". */
  detail?: ReactNode;
  /** The next step in plain words, shown under the sentence. */
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div role="alert" className={cn(panel, "flex flex-col gap-2 p-3 sm:p-4", className)}>
      <p className="flex items-start gap-2 text-sm font-semibold text-fg">
        <CircleX className="mt-0.5 size-4 shrink-0 text-danger" strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 break-words">{what}</span>
      </p>
      {hint ? <p className="pl-6 text-sm text-fg-muted">{hint}</p> : null}
      {onRetry || detail ? (
        <div className="flex flex-wrap items-center gap-3 pl-6">
          {onRetry ? (
            <button type="button" onClick={onRetry} disabled={retrying} className={btn.secondary}>
              {retrying ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              Try again
            </button>
          ) : null}
          {detail ? (
            <details className="min-w-0 text-xs text-fg-muted">
              <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-tag font-medium hover:text-heading sm:min-h-0">Details</summary>
              <pre className="mt-1 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-tag bg-sunken p-2 font-mono">
                {detail}
              </pre>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Loading block with a gentle shimmer that stops when reduced motion is requested. */
export function Skeleton({ className }: { className?: string }) {
  const gradientId = `${useId()}-shimmer`;
  return <div aria-hidden className={cn("relative isolate overflow-hidden rounded-control bg-seq-1", className)}>
    <svg className="pointer-events-none absolute inset-0 h-full w-full motion-reduce:hidden" aria-hidden>
      <defs>
        <linearGradient id={gradientId}>
          <stop offset="0" stopColor="var(--color-surface)" stopOpacity="0" />
          <stop offset="0.5" stopColor="var(--color-surface)" stopOpacity="0.6" />
          <stop offset="1" stopColor="var(--color-surface)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="-100%" width="100%" height="100%" fill={`url(#${gradientId})`}>
        <animate attributeName="x" from="-100%" to="100%" dur="1.8s" repeatCount="indefinite" />
      </rect>
    </svg>
  </div>;
}

/** Panel-shaped loading placeholder: a title bar and `rows` row blocks, with an sr-only label. */
export function PanelSkeleton({ rows = 4, label = "Loading", className }: { rows?: number; label?: string; className?: string }) {
  return (
    <div aria-busy="true" className={cn(panel, "p-4", className)}>
      <span role="status" className="sr-only">
        {label}
      </span>
      <div className="mb-2.5 border-b border-line-soft pb-1.5">
        <Skeleton className="h-5 w-48 max-w-full" />
        <Skeleton className="mt-2 h-3 w-72 max-w-full" />
      </div>
      <div className="mt-4 space-y-2">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-7 w-full" />
        ))}
      </div>
    </div>
  );
}

/** Band-shaped loading placeholder (the navy summary band while its numbers load). */
export function BandSkeleton({ label = "Loading the summary", className }: { label?: string; className?: string }) {
  return (
    <div aria-busy="true" className={cn("rounded-band bg-summary p-3.5", className)}>
      <span role="status" className="sr-only">
        {label}
      </span>
      <div aria-hidden className="grid gap-2.5 min-[1101px]:grid-cols-[minmax(0,1.45fr)_minmax(0,6fr)]">
        <div className="flex flex-col justify-center gap-2 py-2">
          <div className="h-6 w-48 max-w-full rounded-control bg-white/25" />
          <div className="h-3 w-56 max-w-full rounded-control bg-white/25" />
          <div className="h-3 w-32 max-w-full rounded-control bg-white/25" />
        </div>
        <div className="grid grid-cols-2 gap-2 min-[701px]:grid-cols-3 min-[1101px]:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-panel border border-accent-50 bg-kpi p-3">
              <Skeleton className="h-3 w-20 max-w-full" />
              <Skeleton className="h-7 w-14 max-w-full" />
              <Skeleton className="h-3 w-16 max-w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
