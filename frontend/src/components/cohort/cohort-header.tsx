import type { ReactNode } from "react";
import { Notice, PageHeader } from "@/components/ui";
import type { Cohort } from "@/lib/types";

/** What the numbers on the page count, in one line ("One paper, each student's latest sheet."). */
export function CohortHeader({
  announcement,
  controls,
  title = "Cohort intelligence",
}: {
  /** Faculty see this page as their Dashboard. */
  title?: string;
  cohort: Cohort | null;
  updatedLabel: string | null;
  pollSeconds: number;
  refreshing: boolean;
  onRefresh: () => void;
  announcement: string;
  onOpenAbout: () => void;
  /** The last refresh failed (the StaleBanner says so; the refresh button's hint too). */
  paused?: boolean;
  /** Batch and paper selects, exam date, Export and Refresh (ScopeBar). */
  controls?: ReactNode;
}) {
  return (
    <>
    <PageHeader
      title={title}
      description="Find who needs support and plan what to teach next."
    />
    <span className="sr-only" role="status" aria-live="polite">
      {announcement}
    </span>
    {controls}
    </>
  );
}

/** Shown when a background refresh fails but earlier data is still on screen. */
export function StaleBanner({ message, updatedLabel }: { message: string; updatedLabel: string | null }) {
  return (
    <Notice tone="warn" title="Refresh paused">
      {updatedLabel ? `Showing data from ${updatedLabel}. ` : null}
      {message} Retrying on its own.
    </Notice>
  );
}
