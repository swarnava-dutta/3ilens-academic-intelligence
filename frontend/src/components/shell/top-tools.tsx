"use client";

import { CircleHelp, LogOut, Route, Settings, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, Suspense, useContext } from "react";
import { signOut } from "@/lib/auth/actions";
import { Button, Select } from "@/components/ui";
import { Menu, type MenuEntry } from "@/components/ui/menu";
import { accountLinks, branchScoped, navGroups } from "./nav-config";
import type { SessionUser } from "./session-context";
import { useStaffRoutes } from "./staff-area";
import { BranchSelect, useOwnerScope, withBranchScope } from "./branch-scope";

/** Supplied by AppShell; public pages have no shell tools. */
export const TopToolsContext = createContext<SessionUser | null>(null);

export function useTopToolsContext() {
  return useContext(TopToolsContext);
}

const ROUND = "relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-border bg-control text-heading transition-colors hover:border-border-strong hover:bg-surface active:bg-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** Global scope and account actions live in the shell, separate from page actions. */
export function TopTools({ mobile = false }: { mobile?: boolean }) {
  const user = useTopToolsContext();
  const staff = useStaffRoutes();
  const scope = useOwnerScope();
  const pathname = usePathname();
  if (!user) return null;
  const student = user.role === "student";
  const { account, help } = accountLinks(user.role);
  const href = (path: string) => scope.enabled ? withBranchScope(path, scope.branchId) : path;
  // Destinations the phone tab bar leaves out (Performance Trend) keep a permanent entry here.
  const offTabs: MenuEntry[] = mobile ? navGroups(user.role).flat().filter((item) => item.phoneTab === false).map(({ href, label, Icon }) => ({ label, href, icon: Icon })) : [];
  const items: MenuEntry[] = [
    ...offTabs,
    ...(offTabs.length ? ["separator" as const] : []),
    ...(user.role === "admin" ? [] : [{ label: account.label, href: href(account.href), icon: Settings }]),
    { label: student ? "Help" : "Support & data rights", href: href(help), icon: CircleHelp },
    ...(!student ? [{ label: "How 3iLens works", href: href(staff.journey), icon: Route }] : []),
    "separator",
    { label: "Sign out", action: signOut, icon: LogOut },
  ];

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2.5 print:hidden">
      {scope.enabled && !mobile && !branchScoped(pathname) ? (
        <p className="flex min-h-11 items-center rounded-control border border-border bg-sunken px-3 text-sm text-fg-muted">All branches · this page covers every branch</p>
      ) : scope.enabled && !mobile ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Suspense fallback={<span className="h-11 w-56 rounded-control border border-border bg-control" />}>
            <BranchSelect>{(value, change) => (
              <Select aria-label="Branch" value={value ?? ""} onChange={(e) => change(e.target.value)} disabled={scope.loading && !scope.branches.length} className="w-64 max-w-full [&_select]:h-11">
                <option value="">Branch: All branches</option>
                {scope.branches.map((b) => <option key={b.id} value={b.id}>Branch: {b.name}, {b.city}</option>)}
                {value !== null && !scope.branches.some((b) => b.id === value) ? <option value={value}>Branch: {value}</option> : null}
              </Select>
            )}</BranchSelect>
          </Suspense>
          {scope.error ? <div role="status" className="flex flex-wrap items-center gap-1 text-xs text-fg-muted">Branch options unavailable.<Button size="sm" variant="quiet" onClick={() => void scope.reload()} busy={scope.loading}>Retry</Button></div> : null}
        </div>
      ) : null}
      <div className={mobile ? undefined : "hidden lg:block"}><Menu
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
      /></div>
    </div>
  );
}
