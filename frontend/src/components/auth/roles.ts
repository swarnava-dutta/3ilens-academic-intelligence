import { Building2, GraduationCap, Presentation, type LucideIcon } from "lucide-react";
import type { DemoAccountId } from "@/lib/auth/types";

/** The three ways into the app, as /login and /signup name them in `?role=`. */
export type RoleId = "student" | "faculty" | "owner";

export interface RoleInfo {
  id: RoleId;
  /** The full role name, including its accessible tab name ("Institute Owner"). */
  label: string;
  /** A compact visible tab name; the full role name stays available. */
  tab?: string;
  /** A shorter tab name for phones ("Owner"); the full name stays the accessible one. */
  short?: string;
  /** The role in running text ("your institute owner account"). */
  noun: string;
  icon: LucideIcon;
  /** The demo account that signs in as this role. */
  account: DemoAccountId;
}

export const ROLES: readonly RoleInfo[] = [
  { id: "student", label: "Student", noun: "student", icon: GraduationCap, account: "student" },
  { id: "faculty", label: "Faculty / Academic head", tab: "Faculty", short: "Faculty", noun: "faculty", icon: Presentation, account: "faculty" },
  { id: "owner", label: "Institute Owner", short: "Owner", noun: "institute owner", icon: Building2, account: "admin" },
];

export const ROLE: Record<RoleId, RoleInfo> = {
  student: ROLES[0],
  faculty: ROLES[1],
  owner: ROLES[2],
};

/** The role tabs and the panel they control (each page renders one set). */
export const ROLE_PANEL_ID = "auth-role-panel";
export const roleTabId = (role: RoleId) => `auth-role-tab-${role}`;

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The role a sign-in or sign-up page opens on: `?role=` when it names one, else the area `?next=`
 * leads to: /institute is the owner's area, /faculty the faculty's.
 */
export function roleFor(role: unknown, next: unknown): RoleId {
  const asked = first(role);
  if (asked === "student" || asked === "faculty" || asked === "owner") return asked;
  const target = first(next);
  if (typeof target === "string") {
    const path = target.split(/[?#]/, 1)[0].toLowerCase();
    if (/^\/(institute|owner)(\/|$)/.test(path)) return "owner";
    if (/^\/faculty(\/|$)/.test(path)) return "faculty";
  }
  return "student";
}

/** A link to /login or /signup that keeps the role and ?next=. */
export function authHref(to: "/login" | "/signup", role: RoleId, next: string | null): string {
  const params = new URLSearchParams({ role });
  if (next) params.set("next", next);
  return `${to}?${params.toString()}`;
}
