import { BandSkeleton, Skeleton } from "@/components/ui/states";
import { panel } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

function PanelShape({ rows, className }: { rows: number; className?: string }) {
  return (
    <div className={cn(panel, "p-4", className)}>
      <Skeleton className="h-4 w-44 max-w-full" />
      <Skeleton className="mt-2 h-3 w-72 max-w-full" />
      <div className="mt-4 space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-start gap-3">
            <Skeleton className="size-6 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-3 w-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Static placeholder shaped like the report (header, notice, summary band, the tab row, then the
 * focal panel beside the marks-lost panel and the side column). No pulse or shimmer; no hooks, so it
 * is safe in Server Components and as the route's prerendered shell.
 */
export function ReportSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <span role="status" className="sr-only">
        Loading the student report
      </span>
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between" aria-hidden>
        <div className="space-y-2">
          <Skeleton className="h-3 w-40 max-w-full" />
          <Skeleton className="h-6 w-56 max-w-full" />
          <Skeleton className="h-3.5 w-64 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-9 w-32" />
        </div>
      </div>
      <Skeleton className="h-10 w-full rounded-control" />
      <BandSkeleton label="Loading the score" />
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5" aria-hidden>
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[42px] rounded-control" />
        ))}
      </div>
      <div className="grid grid-cols-1 items-start gap-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(205px,16.7%)]" aria-hidden>
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
          <PanelShape rows={4} />
          <div className={cn(panel, "p-4")}>
            <Skeleton className="h-4 w-40" />
            <div className="mt-4 flex items-center gap-5">
              <Skeleton className="size-32 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-5/6" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            </div>
          </div>
        </div>
        <PanelShape rows={3} />
      </div>
    </div>
  );
}
