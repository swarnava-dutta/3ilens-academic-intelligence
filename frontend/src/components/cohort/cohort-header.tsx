import type { ReactNode } from "react";
import { link, Notice, PageHeader } from "@/components/ui";
import { plural } from "@/lib/format";
import type { Cohort } from "@/lib/types";

/** What the numbers on the page count, in one line ("One paper, each student's latest sheet."). */
function modeSentence(cohort: Cohort): string {
  const scope = cohort.scope;
  if (!scope) return "Every graded sheet in this view.";
  if (scope.mode === "all") {
    return (scope.tests ?? 2) > 1
      ? "Each student's latest paper, compared by percentage."
      : "Each student's latest sheet.";
  }
  return "One paper, each student's latest sheet.";
}

export function CohortHeader({
  cohort,
  announcement,
  onOpenAbout,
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
  /** Batch and paper selects, exam date, Share and Refresh (ScopeBar). */
  controls?: ReactNode;
}) {
  // Every sheet in scope (any status, before the one-per-student rule); older APIs: the v1 counts.
  const demo = cohort?.scope?.demo_sheets ?? cohort?.demo_count ?? 0;
  const total = cohort?.scope?.sheets_in_scope ?? demo + (cohort?.real_count ?? 0);

  return (
    <>
    <PageHeader
      title={title}
      description={
        cohort ? (
          <>
            {modeSentence(cohort)}
            {demo > 0 ? (
              <>
                {" "}
                <a href="#about-data" onClick={onOpenAbout} className={link}>
                  {demo === total ? "Sample data" : `${demo} of ${plural(total, "sheet")} are sample data`}
                </a>
              </>
            ) : null}
          </>
        ) : (
          "Loading"
        )
      }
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
