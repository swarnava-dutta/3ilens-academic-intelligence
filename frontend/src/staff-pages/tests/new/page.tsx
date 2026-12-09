import type { Metadata } from "next";
import { Suspense } from "react";
import "katex/dist/katex.min.css";
import { MockTestView } from "@/components/mock-test/mock-test-view";
import { PanelSkeleton } from "@/components/ui";

export const metadata: Metadata = {
  title: "Generate candidate paper",
  description:
    "Build a question paper from official NEET and AIPMT past papers: a full mock or a chapter practice test, saved to print or assign, or tried at once in the browser.",
};

// Server Component shell; the builder and the in-browser test run on the client.
export default function NewTestPage() {
  return (
    <Suspense fallback={<PanelSkeleton rows={5} label="Loading candidate paper setup" />}>
      <MockTestView />
    </Suspense>
  );
}
