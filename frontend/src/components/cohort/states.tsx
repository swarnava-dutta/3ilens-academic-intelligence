"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { Upload, ClipboardList, TriangleAlert } from "lucide-react";
import { BandSkeleton, btn, EmptyState, ErrorState, PageHeader, Panel, PanelSkeleton, Skeleton } from "@/components/ui";

/** First load: the shape of the page (title and selects, the band, the overview panels, the tabs). */
export function CohortSkeleton() {
  return (
    <div aria-busy="true" className="space-y-4">
      <span role="status" className="sr-only">
        Loading cohort intelligence
      </span>
      <div aria-hidden className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-9 w-80 max-w-full" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>
      <BandSkeleton />
      <div aria-hidden className="grid grid-cols-3 gap-2 min-[701px]:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11 rounded-control" />)}
      </div>
      <div aria-hidden className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-12">
        <PanelSkeleton rows={5} label="" className="md:col-span-2 xl:col-span-8" />
        <PanelSkeleton rows={4} label="" className="xl:col-span-4" />
        <PanelSkeleton rows={4} label="" className="xl:col-span-6" />
        <PanelSkeleton rows={3} label="" className="xl:col-span-6" />
      </div>
    </div>
  );
}

export function CohortErrorCard({
  message,
  onRetry,
  retrying,
  title = "Cohort intelligence",
}: {
  title?: string;
  message: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <div className="space-y-4">
      <PageHeader title={title} />
      <Panel icon={TriangleAlert} title="Results unavailable">
        <ErrorState
          what="Could not load the class results."
          hint="The page keeps trying on its own. If it stays down, ask your admin to check the server."
          onRetry={onRetry}
          retrying={retrying}
          detail={message}
        />
      </Panel>
    </div>
  );
}

/** No graded sheet anywhere in scope yet. */
export function CohortEmpty({ reading }: { reading: number }) {
  const staff = useStaffRoutes();
  return (
    <Panel icon={ClipboardList} title="No graded sheets yet">
      <EmptyState
        title="Upload the question paper and the answer sheets in Intake."
        body={
          <>
            Each student&apos;s report and this class view appear once the sheets are read.
            {reading > 0 ? ` ${reading === 1 ? "1 sheet is" : `${reading} sheets are`} being read now; this page updates on its own.` : ""}
          </>
        }
        action={
          <Link href={staff.intake()} className={btn.primary}>
            <Upload className="size-4" strokeWidth={1.75} aria-hidden />
            Go to Intake
          </Link>
        }
      />
    </Panel>
  );
}

/** The test (or batch) in the link no longer exists: a scope problem, not an outage. */
export function ScopeGone({
  kind,
  onLatest,
  onAllBatches,
}: {
  kind: "test" | "batch";
  onLatest: () => void;
  onAllBatches: () => void;
}) {
  return (
    <Panel icon={ClipboardList} title={kind === "test" ? "This test is no longer available" : "This batch is no longer available"}>
      <div role="alert">
        <EmptyState
          title={
            kind === "test"
              ? "The link points to a test that was removed or replaced."
              : "The link points to a batch that was removed."
          }
          body={kind === "test" ? "Open the batch's latest test instead." : "Open all batches instead."}
          action={
            <>
              {kind === "test" ? (
                <button type="button" onClick={onLatest} className={btn.primary}>
                  Open the latest test
                </button>
              ) : null}
              <button type="button" onClick={onAllBatches} className={kind === "test" ? btn.secondary : btn.primary}>
                All batches
              </button>
            </>
          }
        />
      </div>
    </Panel>
  );
}
