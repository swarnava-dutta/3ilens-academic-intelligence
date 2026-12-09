import type { Metadata } from "next";
import { Suspense } from "react";
import { InstituteReportList } from "@/components/report/report-list";
import { PageHeader, PanelSkeleton } from "@/components/ui";

export const metadata: Metadata = {
  title: "Review & release",
  description: "Every answer sheet with its status · open one to review and release the report.",
};

// Fetched in the browser from the API; the prerendered shell is the header and a skeleton.
export default function Page() {
  return (
    <div className="flex min-w-0 flex-col">
      <PageHeader title="Review & release" description="Every answer sheet with its status · open one to review and release the report." />
      <Suspense fallback={<PanelSkeleton rows={5} label="Loading the reports" />}>
        <InstituteReportList />
      </Suspense>
    </div>
  );
}
