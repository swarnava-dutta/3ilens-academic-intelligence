"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ui";
import { AuthShell } from "@/components/shell/auth-shell";

/** A page outside the areas (or an area frame) that failed to render: what failed, "Try again", Details. */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <AuthShell title="This page could not be shown">
      <ErrorState
        what="Something failed while loading the page."
        onRetry={retry}
        detail={error instanceof Error ? error.message : undefined}
      />
    </AuthShell>
  );
}
