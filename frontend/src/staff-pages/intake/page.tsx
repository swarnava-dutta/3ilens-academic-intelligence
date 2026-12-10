import { Suspense } from "react";
import type { Metadata } from "next";
import { BandSkeleton, PageHeader, PanelSkeleton } from "@/components/ui";
import { FacultyWorkspace } from "@/components/workspace/faculty-workspace";

export const metadata: Metadata = {
  title: "Intake & review",
  description: "Check each graded answer sheet, then release it to the student.",
};

/** Shaped like the page while ?test= and the filters are read from the URL. */
function IntakeSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title="Intake & review"
        description="Check each graded answer sheet, then release it to the student."
        className="mb-[6px]"
      />
      <BandSkeleton label="Loading Intake & review" />
      <PanelSkeleton rows={6} label="Loading the upload panel" />
      <PanelSkeleton rows={2} label="Loading Structured OMR response import" />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<IntakeSkeleton />}>
      <FacultyWorkspace />
    </Suspense>
  );
}
