import type { AuthRole } from "./types";
import { staffBaseForRole } from "@/lib/staff-routes";

export function homeForRole(role: AuthRole): string {
  return staffBaseForRole(role) ?? "/student";
}

function isRelativePath(value: string): boolean {
  return (
    value.startsWith("/") &&
    !value.includes("//") &&
    !value.includes("\\") &&
    !/[\u0000-\u0020\u007f]/.test(value)
  );
}

/** Accept a site-relative destination, including its query, without auth loops. */
export function safeNext(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  let decoded = value;
  for (let depth = 0; depth < 5; depth += 1) {
    if (!isRelativePath(decoded)) return null;
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
      if (depth === 4) return null;
    } catch {
      return null;
    }
  }
  if (!isRelativePath(decoded)) return null;
  const origin = "https://demo.3ilens.test";
  const checked = new URL(decoded, origin);
  const path = checked.pathname.replace(/\/+$/, "").toLowerCase();
  if (checked.origin !== origin || path === "/login" || path === "/signup") {
    return null;
  }
  const target = new URL(value, origin);
  return target.pathname + target.search + target.hash;
}
