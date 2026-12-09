import {
  ChartColumn,
  CalendarCheck,
  ClipboardList,
  FileBarChart,
  FileUp,
  LayoutDashboard,
  Plug,
  HandHeart,
  Landmark,
  Settings,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { AuthRole } from "@/lib/auth/types";
import { staffBaseForRole, staffRoutes } from "@/lib/staff-routes";

export type NavItem = {
  href: string;
  label: string;
  Icon: LucideIcon;
  /** Only this exact path is "current" (area homes); otherwise the longest matching prefix wins. */
  exact?: boolean;
  /** Additional path prefixes represented by this item. Direct path and tab matches take priority. */
  also?: readonly string[];
  /** Tabs represented by this item, including items that link to a particular tab. */
  tabs?: readonly string[];
};

/** Navigation groups, split by a hairline in the rail. */
export type NavGroup = readonly NavItem[] & { label?: string; collapsible?: boolean };
export type NavGroups = readonly NavGroup[];

const STUDENT: NavGroups = [
  [
    { href: "/student", label: "Dashboard", Icon: LayoutDashboard, exact: true },
    { href: "/student/tests", label: "Assessments", Icon: ClipboardList },
    { href: "/student/upload", label: "Assessment intake", Icon: FileUp },
    { href: "/student/reports", label: "My Results", Icon: FileBarChart },
    { href: "/student/plan", label: "Study Plan", Icon: CalendarCheck },
    { href: "/student/progress", label: "Performance Trend", Icon: TrendingUp },
  ],
];

/** Faculty: grade, review, then act on the class results. */
const faculty = staffRoutes("/faculty");
const owner = staffRoutes("/institute");
const FACULTY_V3: NavGroup = [
  { href: faculty.home, label: "Dashboard", Icon: LayoutDashboard, exact: true, also: [faculty.students()] },
  { href: faculty.tests, label: "Assessment planning", Icon: ClipboardList },
  { href: faculty.intake(), label: "Intake & review", Icon: FileUp, also: [faculty.reports] },
  { href: `${faculty.students()}?tab=topics`, label: "Interventions & retests", Icon: HandHeart, exact: true },
];
const OWNER_V3: NavGroup = [
  { href: owner.home, label: "Dashboard", Icon: LayoutDashboard, exact: true, tabs: ["progress", "topics", "behaviour", "whatif"] },
  { href: owner.settings, label: "Sales & workspace", Icon: Settings },
  { href: `${owner.home}?tab=faculty`, label: "Governance & renewal", Icon: Landmark, exact: true, tabs: ["faculty", "interventions", "cost"] },
];
const ADMIN_V3: NavGroup = Object.assign([
  { href: owner.students(), label: "Roster & enrollment", Icon: Users },
  { href: owner.intake(), label: "Intake & review", Icon: FileUp, also: [owner.reports] },
  { href: owner.integrations, label: "Data & integration", Icon: Plug },
], { label: "Institute admin" });
const ACADEMIC: NavGroup = Object.assign([
  { href: owner.cohort(), label: "Cohort intelligence", Icon: ChartColumn },
  { href: owner.tests, label: "Assessment planning", Icon: ClipboardList },
  { href: `${owner.students()}?tab=topics`, label: "Interventions & retests", Icon: HandHeart, exact: true },
], { label: "Academic workflow", collapsible: true });

export function navGroups(role: AuthRole): NavGroups {
  if (role === "student") return STUDENT;
  return role === "admin" ? [OWNER_V3, ADMIN_V3, ACADEMIC] : [FACULTY_V3];
}

/** Exact homes and the longest matching path win, with a matching tab taking priority on the same path. */
export function currentHref(groups: NavGroups, pathname: string | null, searchParams?: Pick<URLSearchParams, "get"> | null): string | null {
  if (!pathname) return null;
  let best: string | null = null;
  let bestScore = -1;
  const currentTab = searchParams?.get("tab") ?? null;
  for (const item of groups.flat()) {
    const [path, query] = item.href.split("?");
    const tab = new URLSearchParams(query).get("tab");
    if (tab && tab !== currentTab && !item.tabs?.includes(currentTab ?? "")) continue;
    if (!tab && currentTab && item.tabs && !item.tabs.includes(currentTab)) continue;
    const hit = item.exact ? pathname === path : pathname === path || pathname.startsWith(`${path}/`);
    let score = hit ? path.length * 2 + (tab ? 1 : 0) : -1;
    for (const aliasPath of item.also ?? []) {
      if (pathname === aliasPath || pathname.startsWith(`${aliasPath}/`)) {
        score = Math.max(score, aliasPath.length * 2 - 1);
      }
    }
    if (score > bestScore) {
      best = item.href;
      bestScore = score;
    }
  }
  return best;
}

/** Account and help pages of each area, used by the profile menu. */
export function accountLinks(role: AuthRole): { account: { href: string; label: string }; help: string } {
  const base = staffBaseForRole(role);
  if (!base) return { account: { href: "/student/account", label: "Account" }, help: "/student/help" };
  const staff = staffRoutes(base);
  return { account: { href: staff.settings, label: "Settings" }, help: staff.help };
}
