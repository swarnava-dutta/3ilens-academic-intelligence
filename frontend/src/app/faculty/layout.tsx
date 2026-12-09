import type { ReactNode } from "react";
import { HealthProvider } from "@/components/shell/health";
import { StaffAreaProvider } from "@/components/shell/staff-area";

export default function FacultyLayout({ children }: { children: ReactNode }) {
  return (
    <StaffAreaProvider base="/faculty">
      <HealthProvider>{children}</HealthProvider>
    </StaffAreaProvider>
  );
}
