"use client";

import { useEffect } from "react";
import { ErrorState, PageHeader } from "@/components/ui";

/** An area page that failed to render, shown inside the area's shell: what failed, "Try again", Details. */
export function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="space-y-6">
      <PageHeader title="This page could not be shown" />
      <ErrorState
        what="Something failed while loading the page."
        onRetry={retry}
        detail={error instanceof Error ? error.message : undefined}
      />
    </div>
  );
}
