"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileSearch, FileX, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Breadcrumbs, PageHeader } from "@/components/ui";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { btn, panel } from "@/components/ui/styles";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { ReportArea } from "./report-view-mode";

/** The list each area's reports live in, as the rail names it. */
const LIST_LABEL: Record<ReportArea, string> = { student: "My Results", institute: "Review & release" };

export function ReportBreadcrumbs({ area = "institute", title = "Report" }: { area?: ReportArea; title?: string }) {
  const staff = useStaffRoutes();
  return (
    <div className="min-w-0 print:hidden">
      <Breadcrumbs items={[{ label: LIST_LABEL[area], href: area === "student" ? routes.student.reports : staff.reports }, { label: title?.trim() || "Report" }]} />
    </div>
  );
}

/** A state box (EmptyState, ErrorState) drawn flat inside the state panel. */
const flat = "border-0 bg-transparent bg-none p-0 shadow-none sm:p-0";

/**
 * The report's not-found and load-error states: the page header, then one calm centred panel with an
 * icon and the next step.
 */
function StatePage({ title, area, icon: Icon, children }: { title: string; area?: ReportArea; icon: LucideIcon; children: ReactNode }) {
  return (
    <div>
      <PageHeader breadcrumbs={<ReportBreadcrumbs area={area} />} title={title} />
      <section aria-label={title} className={cn(panel, "mx-auto flex max-w-2xl items-start gap-3 p-4 sm:p-5")}>
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-50 text-kpi-icon">
          <Icon className="size-6" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">{children}</div>
      </section>
    </div>
  );
}

/**
 * Not found. In the student area this also covers another student's report, so it never says
 * whether the id exists.
 */
export function ReportNotFound({ id, area = "institute" }: { id?: string; area?: "student" | "institute" }) {
  const staff = useStaffRoutes();
  if (area === "student") {
    return (
      <StatePage title="Report not found" area={area} icon={FileSearch}>
        <EmptyState
          className={flat}
          title="There is no report of yours at this link."
          body="Your reports are listed on My Results, newest first."
          action={
            <>
              <Link href={routes.student.reports} className={btn.primary}>
                Open My Results
              </Link>
              <Link href={routes.student.home} className={btn.secondary}>
                Go to the dashboard
              </Link>
            </>
          }
        />
      </StatePage>
    );
  }
  return (
    <StatePage title="Report not found" area={area} icon={FileSearch}>
      <EmptyState
        className={flat}
        title={
          id ? (
            <>
              There is no submission with ID <span className="font-mono">{id}</span>.
            </>
          ) : (
            "This report link is not valid."
          )
        }
        body="It may have been removed, or the link may be wrong. Find it in Review & release or Students, or upload the sheet on Intake & review."
        action={
          <>
            <Link href={staff.reports} className={btn.primary}>
              Go to Review &amp; release
            </Link>
            <Link href={staff.students()} className={btn.secondary}>
              Go to Students
            </Link>
            <Link href={staff.intake()} className={btn.secondary}>
              Go to Intake
            </Link>
          </>
        }
      />
    </StatePage>
  );
}

export function ReportLoadError({ message, onRetry, area }: { message: string; onRetry?: () => void; area?: ReportArea }) {
  const pathname = usePathname();
  const reportArea = area ?? (pathname.startsWith("/student/") ? "student" : "institute");
  return (
    <StatePage title="Report" area={reportArea} icon={FileX}>
      <ErrorState
        className={flat}
        what="Could not load this report."
        hint="Check your connection, then try again."
        onRetry={onRetry}
        detail={message}
      />
    </StatePage>
  );
}
