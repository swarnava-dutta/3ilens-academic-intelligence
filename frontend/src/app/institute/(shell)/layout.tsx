import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { SessionGate } from "@/components/shell/session-gate";
import { ShellSkeleton } from "@/components/shell/shell-skeleton";

export default function InstituteShellLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton base="/institute" />}>
      <SessionGate area="admin">
        <AppShell area="admin">{children}</AppShell>
      </SessionGate>
    </Suspense>
  );
}
