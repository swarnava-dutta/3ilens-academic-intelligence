import type { Metadata } from "next";
import { Suspense } from "react";
import { OwnerDashboard, OwnerSkeleton } from "@/components/owner/owner-dashboard";

export const metadata: Metadata = {
  title: "Dashboard",
  description:
    "What needs attention across the institution: students at risk, reports awaiting release, batches, progress, topics, exam behaviour, faculty follow-through, interventions and grading cost.",
};

// Server Component shell; the dashboard is a Client Component that fetches from the FastAPI backend
// in the browser (and reads ?tab= with useSearchParams), so the prerendered shell is the skeleton.
export default function OwnerPage() {
  return (
    <Suspense fallback={<OwnerSkeleton />}>
      <OwnerDashboard />
    </Suspense>
  );
}
