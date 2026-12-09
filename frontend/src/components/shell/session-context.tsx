"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { AuthIdentity } from "@/lib/auth/types";

/**
 * The signed-in demo account for Client Components: name, role, institution, batch, student key and
 * home. Never a password or the token. SessionGate (server) provides it once the cookie is verified.
 */
export type SessionUser = AuthIdentity;

const SessionContext = createContext<SessionUser | null>(null);

export function SessionProvider({ user, children }: { user: SessionUser; children: ReactNode }) {
  return <SessionContext value={user}>{children}</SessionContext>;
}

/** The signed-in user. Only inside /student, /faculty or /institute (their layouts provide it). */
export function useSession(): SessionUser {
  const user = useContext(SessionContext);
  if (!user) throw new Error("useSession() is only available inside the student, faculty and owner areas.");
  return user;
}

/** The signed-in user, or null outside the areas (login, sign-up, not-found). */
export function useOptionalSession(): SessionUser | null {
  return useContext(SessionContext);
}
