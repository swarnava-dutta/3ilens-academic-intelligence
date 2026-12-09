import type { ReactNode } from "react";
import { HealthProvider } from "@/components/shell/health";
import { StaffAreaProvider } from "@/components/shell/staff-area";

export default function InstituteLayout({ children }: { children: ReactNode }) {
  return (
    <StaffAreaProvider base="/institute">
      <HealthProvider>{children}</HealthProvider>
    </StaffAreaProvider>
  );
}
