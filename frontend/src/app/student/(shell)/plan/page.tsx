import type { Metadata } from "next";
import { Suspense } from "react";
import { StudentPlan } from "@/components/plan/student-plan";
import { PageHeader, PanelSkeleton } from "@/components/ui";

export const metadata: Metadata = {
  title: "Study Plan",
  description: "Your priorities for the final exam and this week's study blocks from your latest report, then your pending actions by date.",
};

// Built in the browser from the signed-in student's own reports and pending actions.
export default function Page() {
  return (
    <div className="flex flex-col">
      <PageHeader
        title="Study Plan"
        description="What to practise first, from your latest report, and what you planned for later."
      />
      <Suspense fallback={<PanelSkeleton rows={5} label="Loading your plan" />}>
        <StudentPlan />
      </Suspense>
    </div>
  );
}
