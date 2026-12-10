import type { Metadata } from "next";
import { Suspense } from "react";
import { InstituteReportList } from "@/components/report/report-list";
import { PanelSkeleton } from "@/components/ui";

export const metadata: Metadata = {
  title: "Intake & review",
  description: "Every answer sheet with its status: check, release and open reports in Intake & review.",
};

// Results live in Intake & review now; this route keeps old links working by forwarding there.
export default function Page() {
  return (
    <Suspense fallback={<PanelSkeleton rows={5} label="Opening Intake & review" />}>
      <InstituteReportList />
    </Suspense>
  );
}
