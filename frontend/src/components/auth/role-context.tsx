"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { RoleId } from "./roles";

interface RoleState {
  role: RoleId;
  /** The role shown before the last change, while the showcase fades it out. */
  previous: RoleId | null;
  /** True once the visitor has picked a role, so the showcase only fades on a real change. */
  changed: boolean;
  setRole: (role: RoleId) => void;
  /** The fade-out of `previous` has finished. */
  settle: () => void;
}

const RoleContext = createContext<RoleState | null>(null);

/**
 * The role chosen in the tabs of /login and /signup, shared by the tabs, the form and the navy
 * showcase. The page reads it from `?role=` (roles.ts `roleFor`) and passes it in; a change shows at
 * once and is written back to the URL with history.replaceState (no server round trip, no scroll),
 * keeping ?next= and anything else there. useSearchParams follows it.
 */
export function RoleProvider({ initial, children }: { initial: RoleId; children: ReactNode }) {
  const [state, setState] = useState<{ role: RoleId; previous: RoleId | null; changed: boolean }>({
    role: initial,
    previous: null,
    changed: false,
  });

  const setRole = useCallback(
    (next: RoleId) => {
      if (next === state.role) return;
      setState({ role: next, previous: state.role, changed: true });
      const params = new URLSearchParams(window.location.search);
      params.set("role", next);
      window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
    },
    [state.role],
  );
  const settle = useCallback(() => setState((s) => (s.previous ? { ...s, previous: null } : s)), []);

  const value = useMemo(() => ({ ...state, setRole, settle }), [state, setRole, settle]);
  return <RoleContext value={value}>{children}</RoleContext>;
}

export function useRole(): RoleState {
  const value = useContext(RoleContext);
  if (!value) throw new Error("useRole() needs a RoleProvider around the sign-in or sign-up page.");
  return value;
}

/** The chosen role, or null outside a RoleProvider. */
export function useOptionalRole(): RoleId | null {
  return useContext(RoleContext)?.role ?? null;
}
