import "server-only";

import { cacheLife } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resolveSessionToken } from "./accounts";
import { homeForRole, safeNext } from "./redirects";
import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS, signSessionToken } from "./token";
import type { AuthIdentity, AuthRole, AuthSession, DemoAccountId } from "./types";

export { safeNext } from "./redirects";
export { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "./token";

export async function getSession(): Promise<AuthSession | null> {
  return resolveSessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value);
}

/** Call from a Server Component inside Suspense, never at a layout's top level. */
export async function getCurrentUser(): Promise<AuthSession | null> {
  "use cache: private";
  cacheLife({ stale: 30 });
  return getSession();
}

export async function requireRole(
  roles: AuthRole | readonly AuthRole[],
  next?: string,
): Promise<AuthSession> {
  const allowed = typeof roles === "string" ? [roles] : roles;
  const session = await getSession();
  if (!session) {
    const target = safeNext(next);
    redirect(target ? `/login?next=${encodeURIComponent(target)}` : "/login");
  }
  if (!allowed.includes(session.role)) {
    const denied = allowed.includes("student")
      ? "student"
      : allowed.length === 1 && allowed[0] === "admin" ? "admin" : "faculty";
    redirect(`${homeForRole(session.role)}?denied=${denied}`);
  }
  return session;
}

/** The identity a Client Component may hold: no password (accounts never carry one here) and no token times. */
export function publicIdentity(session: AuthSession): AuthIdentity {
  return {
    id: session.id,
    role: session.role,
    name: session.name,
    email: session.email,
    roleLabel: session.roleLabel,
    institutionId: session.institutionId,
    institutionLabel: session.institutionLabel,
    batchId: session.batchId,
    batchLabel: session.batchLabel,
    studentKey: session.studentKey,
    demo: session.demo,
    exam: session.exam,
    examYear: session.examYear,
    home: session.home,
  };
}

/** Cookie writes are only valid from a Server Action or Route Handler. */
export async function createSession(subject: DemoAccountId | AuthIdentity): Promise<void> {
  const token = await signSessionToken(subject);
  const claimsExpiry = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
  (await cookies()).set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
    expires: new Date(claimsExpiry * 1000),
  });
}

export async function deleteSession(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });
}
