import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import { Suspense } from "react";
import { PanelSkeleton } from "@/components/ui";
import { TakeTestView } from "@/components/tests/take-test-view";

export const metadata: Metadata = {
  title: "Take test",
  description: "Take a saved test online against the clock, then see the score, every answer and the solutions.",
};

// TakeTestView reads the id (useParams) and the assignment (useSearchParams), so it sits inside <Suspense>.
// The attempt is filed under the signed-in student (app/student/api/tests/[id]/attempts).
export default function TakeTestPage() {
  return (
    <Suspense fallback={<PanelSkeleton rows={6} label="Loading the test" />}>
      <TakeTestView audience="student" />
    </Suspense>
  );
}
