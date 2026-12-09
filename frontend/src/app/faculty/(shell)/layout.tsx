import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { SessionGate } from "@/components/shell/session-gate";
import { ShellSkeleton } from "@/components/shell/shell-skeleton";

export default function FacultyShellLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton base="/faculty" />}>
      <SessionGate area="faculty">
        <AppShell area="faculty">{children}</AppShell>
      </SessionGate>
    </Suspense>
  );
}
