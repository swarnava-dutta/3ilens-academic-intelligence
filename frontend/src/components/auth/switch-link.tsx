"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { link } from "@/components/ui";
import { cn } from "@/lib/utils";
import { useOptionalRole } from "./role-context";
import { authHref } from "./roles";

type To = "/login" | "/signup";

/** At least 44 x 44 px, so even the short "Sign in" is a full touch target in the logo bar. */
const linkClass = cn(link, "inline-flex min-h-11 min-w-11 items-center justify-center");

function Carried({ to, children }: { to: To; children: ReactNode }) {
  const next = useSearchParams().get("next");
  const role = useOptionalRole();
  const href = role ? authHref(to, role, next) : next ? `${to}?next=${encodeURIComponent(next)}` : to;
  return (
    <Link href={href} className={linkClass}>
      {children}
    </Link>
  );
}

/**
 * A link between /login and /signup that keeps the chosen role and ?next=, so a deep link survives
 * whichever way the visitor signs in. Falls back to the plain path until the URL is read.
 */
export function SwitchLink({ to, children }: { to: To; children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <Link href={to} className={linkClass}>
          {children}
        </Link>
      }
    >
      <Carried to={to}>{children}</Carried>
    </Suspense>
  );
}
