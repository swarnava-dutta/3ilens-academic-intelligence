"use client";

import { useSearchParams } from "next/navigation";
import { currentHref, navGroups } from "@/components/shell/nav-config";
import { Notice } from "@/components/ui";

const GROUPS = [...navGroups("faculty"), ...navGroups("admin"), ...navGroups("student")];
const ITEMS = GROUPS.flat();

/** What to call the page a path opens: its rail name ("/faculty/intake" is Intake & review), if any. */
function pageName(next: string): string | null {
  const path = next.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const href = currentHref(GROUPS, path);
  if (href === "/student" || href === "/faculty" || href === "/institute") return "your dashboard";
  return ITEMS.find((item) => item.href === href)?.label ?? null;
}

/**
 * On /login?next=…: says that signing in returns the visitor to the page they opened (a deep link, or
 * the page they were on when their sign-in ran out), by its rail name when it has one. Reads the URL,
 * so render it inside <Suspense>.
 */
export function NextNotice() {
  const next = useSearchParams().get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) return null;
  const name = pageName(next);
  return (
    <Notice tone="info" className="mb-6">
      Sign in to continue to{" "}
      {name ? <strong className="font-semibold text-heading">{name}</strong> : "the page you opened"}. You will go
      straight there afterwards.
    </Notice>
  );
}
