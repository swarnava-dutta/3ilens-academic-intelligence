import type { Metadata } from "next";
import { InstituteDashboard } from "@/components/institute/institute-dashboard";

export const metadata: Metadata = {
  title: "Institute dashboard",
  description: "Sheets that need your input, grading in progress, recent results, tests due and batches.",
};

export default function Page() {
  return <InstituteDashboard />;
}
