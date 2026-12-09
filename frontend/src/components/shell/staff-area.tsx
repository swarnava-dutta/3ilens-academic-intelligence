"use client";

import { createContext, useContext, useMemo, type JSX, type ReactNode } from "react";
import { useOptionalSession } from "@/components/shell/session-context";
import { staffBaseForRole, staffRoutes, type StaffBase } from "@/lib/staff-routes";

const StaffAreaContext = createContext<StaffBase | null>(null);

export function StaffAreaProvider({ base, children }: { base: StaffBase; children: ReactNode }): JSX.Element {
  return <StaffAreaContext value={base}>{children}</StaffAreaContext>;
}

export function useStaffBase(): StaffBase {
  const base = useContext(StaffAreaContext);
  const user = useOptionalSession();
  return base ?? (user ? staffBaseForRole(user.role) : null) ?? "/faculty";
}

export function useStaffRoutes(): ReturnType<typeof staffRoutes> {
  const base = useStaffBase();
  return useMemo(() => staffRoutes(base), [base]);
}
