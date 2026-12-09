"use client";

import Link from "next/link";
import { Bell, CircleHelp, LogOut, Route, Settings, UserRound } from "lucide-react";
import { createContext, useContext } from "react";
import { signOut } from "@/lib/auth/actions";
import { routes } from "@/lib/routes";
import { Menu, type MenuEntry } from "@/components/ui/menu";
import { accountLinks } from "./nav-config";
import type { SessionUser } from "./session-context";
import { useStaffRoutes } from "./staff-area";

/** Supplied by AppShell; headers on public pages have no shell tools. */
export const TopToolsContext = createContext<SessionUser | null>(null);

export function useTopToolsContext() {
  return useContext(TopToolsContext);
}

const ROUND = "relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-border bg-control text-heading transition-colors hover:border-border-strong hover:bg-surface active:bg-sunken";

/** Exam context and the signed-in profile menu, without additional data requests. */
export function TopTools() {
  const user = useTopToolsContext();
  const staff = useStaffRoutes();
  if (!user) return null;
  const student = user.role === "student";
  const { account, help } = accountLinks(user.role);
  const items: MenuEntry[] = [
    { label: account.label, href: account.href, icon: Settings },
    { label: student ? "Help" : "Support & data rights", href: help, icon: CircleHelp },
    ...(!student ? [{ label: "How 3iLens works", href: staff.journey, icon: Route }] : []),
    "separator",
    { label: "Sign out", action: signOut, icon: LogOut },
  ];

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2.5 print:hidden">
      <span className="inline-flex min-h-11 items-center gap-1.5 rounded-panel border border-border bg-control px-3 py-2.5 text-sm font-semibold whitespace-nowrap text-heading">
        <span className="font-normal text-fg-muted">Exam:</span> {user.exam || "NEET"}
      </span>
      <Link
        href={student ? routes.student.plan : staff.intake({ status: "HUMAN_REVIEW_REQUIRED" })}
        aria-label={student ? "Open your study plan" : "Open Intake & review: sheets needing review"}
        title={student ? "Study plan" : "Intake & review"}
        className={ROUND}
      >
        <Bell className="size-5" strokeWidth={1.8} aria-hidden />
      </Link>
      <Menu
        label={<UserRound className="size-5" strokeWidth={1.8} aria-hidden />}
        srLabel="Profile menu"
        items={items}
        chevron={false}
        align="end"
        buttonClassName={ROUND}
        header={
          <div className="space-y-1">
            <p className="truncate font-bold text-heading" title={user.name}>{user.name}</p>
            <p className="text-xs text-pretty text-fg-muted">{student ? user.batchLabel || "Student" : `${user.role === "admin" ? "Owner" : "Faculty"} · ${user.institutionLabel}`}</p>
          </div>
        }
      />
    </div>
  );
}
