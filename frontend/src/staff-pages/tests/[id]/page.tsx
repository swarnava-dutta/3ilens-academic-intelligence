import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import { Suspense } from "react";
import { PanelSkeleton } from "@/components/ui";
import { TestDetailView } from "@/components/tests/test-detail-view";

export const metadata: Metadata = {
  title: "Test",
  description: "One saved test: the question paper and answer key as PDFs, its batch assignments and the attempts.",
};

// TestDetailView reads the id with useParams(); under cacheComponents that hook suspends for params not
// known at build time, so it sits inside <Suspense> with a skeleton as the static shell.
export default function TestPage() {
  return (
    <Suspense fallback={<PanelSkeleton rows={6} label="Loading the test" />}>
      <TestDetailView />
    </Suspense>
  );
}
