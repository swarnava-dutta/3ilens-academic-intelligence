import type { Metadata } from "next";
import { Suspense } from "react";
import { StudentReportList } from "@/components/report/report-list";
import { PageHeader, PanelSkeleton } from "@/components/ui";

export const metadata: Metadata = {
  title: "My Results",
  description: "Every test you took and paper you uploaded, newest first, with where each one is.",
};

// The list is fetched in the browser for the signed-in student (useSession reads the session inside
// the area's Suspense boundary), so the prerendered shell is the header and a skeleton.
export default function Page() {
  return (
    <div className="flex min-w-0 flex-col">
      <PageHeader title="My Results" description="Every test you took and paper you uploaded, newest first." />
      <Suspense fallback={<PanelSkeleton rows={4} label="Loading your reports" />}>
        <StudentReportList />
      </Suspense>
    </div>
  );
}
