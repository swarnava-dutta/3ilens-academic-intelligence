import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { SessionGate } from "@/components/shell/session-gate";
import { ShellSkeleton } from "@/components/shell/shell-skeleton";

export default function StudentShellLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <SessionGate area="student">
        <AppShell area="student">{children}</AppShell>
      </SessionGate>
    </Suspense>
  );
}
