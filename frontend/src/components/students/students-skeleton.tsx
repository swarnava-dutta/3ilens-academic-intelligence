import { BandSkeleton, PanelSkeleton, Skeleton } from "@/components/ui/states";

/** Band, the four modules and roster rows while the roster loads (the header stays interactive).
 * Static blocks: no pulse, no shimmer. */
export function StudentsSkeletonBody() {
  return (
    <div className="space-y-3.5" aria-busy="true">
      <BandSkeleton label="Loading students" />
      <div aria-hidden className="grid grid-cols-2 gap-2.5">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-12" aria-hidden>
        <PanelSkeleton rows={4} label="" className="lg:col-span-2 xl:col-span-8" />
        <PanelSkeleton rows={3} label="" className="xl:col-span-4" />
        <PanelSkeleton rows={5} label="" className="xl:col-span-6" />
        <PanelSkeleton rows={4} label="" className="lg:col-span-2 xl:col-span-6" />
      </div>
      <div aria-hidden className="space-y-3">
        <div className="rounded-panel border border-panel-border bg-panel shadow-panel">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex gap-4 border-b border-line-soft px-3 py-3 last:border-b-0">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Static shell for /students while the URL-driven view hydrates: header, band, modules, rows. */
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
