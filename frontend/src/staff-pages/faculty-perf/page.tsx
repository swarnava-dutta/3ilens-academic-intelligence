import type { Metadata } from "next";
import { Suspense } from "react";
import { FacultyPerformanceView } from "@/components/owner/faculty-performance";
import { PanelSkeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Faculty performance", description: "Review faculty performance and release activity across branches." };

export default function FacultyPerformancePage() {
  return <Suspense fallback={<PanelSkeleton rows={5} label="Loading faculty performance" />}><FacultyPerformanceView /></Suspense>;
}
