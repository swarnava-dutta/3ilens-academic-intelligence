import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PanelSkeleton } from "@/components/ui";
import { TestSheetUpload } from "@/components/student/test-sheet-upload";

export const metadata: Metadata = {
  title: "Upload a test sheet",
  description: "Upload your answer sheet for a practice test you printed; it is graded against the test's saved key.",
};

// The id is request data: under cacheComponents it is read inside <Suspense>, so the skeleton is the static shell.
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PanelSkeleton rows={6} label="Loading the test" />}>
      <SheetUpload params={params} />
    </Suspense>
  );
}

async function SheetUpload({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const testId = Number(id);
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(testId) || testId < 1) notFound();
  return <TestSheetUpload key={testId} testId={testId} />;
}
