"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useOptionalSession } from "@/components/shell/session-context";
import { btn } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

const adminOnlyNotes = (staff: ReturnType<typeof staffRoutes>): Record<string, string> => ({
  [staff.owner]: "The owner view is for the institute admin account.",
  [staff.integrations.split("#", 1)[0]]: "Technical settings are for the institute owner.",
});

/**
 * A step's "Open ..." link. The owner view and technical settings are admin pages, so faculty see a plain note
 * instead of a link that would only bring them back with an access notice.
 */
export function PocLink({ href, label }: { href: string; label: string }) {
  const staff = useStaffRoutes();
  const user = useOptionalSession();
  const note = adminOnlyNotes(staff)[href.split(/[?#]/, 1)[0]];
  if (note && user && user.role !== "admin") {
    return <p className="mt-2 max-w-reading text-dense text-fg-muted wrap-anywhere">{note}</p>;
  }
  return (
    <Link href={href} title={label} aria-label={label} className={cn(btn.secondary, "mt-2 h-11 min-w-0 max-w-full justify-start text-dense")}>
      <span className="min-w-0 truncate whitespace-nowrap">{label}</span>
      <ArrowUpRight className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}
