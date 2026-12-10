import { PanelSkeleton, Skeleton } from "@/components/ui/states";

/** Compact summary, filters and roster rows while the roster loads (the header stays interactive).
 * Static blocks: no pulse, no shimmer. */
export function StudentsSkeletonBody() {
  return (
    <div className="space-y-3.5" aria-busy="true">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-11 w-full" />
      <PanelSkeleton rows={5} label="Loading students" />
    </div>
  );
}

/** Static shell for /students while the URL-driven view hydrates. */
export function StudentsSkeleton() {
  return (
    <div className="space-y-3.5">
      <div className="space-y-2" aria-hidden>
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <StudentsSkeletonBody />
    </div>
  );
}
