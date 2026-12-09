import { redirect } from "next/navigation";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { homeForRole, safeNext } from "@/lib/auth/redirects";
import { decide } from "@/lib/auth/gate";
import { getCurrentUser, publicIdentity } from "@/lib/auth/session";
import { SessionProvider } from "./session-context";

export type Area = "student" | "faculty" | "admin";

/**
 * Second check after src/proxy.ts: reads the session (inside the area layout's Suspense boundary, as
 * cacheComponents requires), applies the same role and deep-link redirects, then provides the
 * password-free identity to the area's Client Components.
 */
export async function SessionGate({ area, children }: { area: Area; children: ReactNode }) {
  const session = await getCurrentUser();
  const home = homeForRole(area);
  const requested = safeNext((await headers()).get("x-3ilens-path"));
  const path = requested?.split(/[?#]/, 1)[0];
  const next = requested && (path === home || path?.startsWith(`${home}/`)) ? requested : home;
  const decision = decide(next, session);
  if (decision.type === "redirect") redirect(decision.target);
  if (!session) redirect(`/login?next=${encodeURIComponent(next)}`);
  const allowed = session.role === area;
  if (!allowed) redirect(`${homeForRole(session.role)}?denied=${area}`);
  return <SessionProvider user={publicIdentity(session)}>{children}</SessionProvider>;
}
