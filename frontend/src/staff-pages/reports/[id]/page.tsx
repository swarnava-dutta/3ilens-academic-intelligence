import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportSkeleton } from "@/components/report/report-skeleton";
import { ReportView } from "@/components/report/report-view";

export const metadata: Metadata = {
  title: "Student report",
  description:
    "One student's marks on one test, in the teacher view: the score against the target, the priorities for the final exam, each subject and every question, with review and release.",
};

// The report is fetched in the browser (GET /api/results/{id}, polled while processing).
// ReportView reads the id with useParams(); under cacheComponents that hook suspends for params not
// known at build time, so it sits inside <Suspense> and the skeleton is the prerendered static shell.
// The institute area opens the teacher view, with Preview as student.
export default function ReportPage() {
  return (
    <Suspense fallback={<ReportSkeleton />}>
      <ReportView area="institute" />
    </Suspense>
  );
}
