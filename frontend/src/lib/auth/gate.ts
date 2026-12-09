import { homeForRole, safeNext } from "./redirects";
import type { AuthIdentity } from "./types";
import { staffBaseForRole, type StaffBase } from "@/lib/staff-routes";

export type GateDecision = { type: "allow" } | { type: "redirect"; target: string };

const allow: GateDecision = { type: "allow" };
const intakeKeys = ["status", "batch_id", "rubric_id", "urgency", "intake"];

function within(path: string, area: string): boolean {
  return path === area || path.startsWith(`${area}/`);
}

function redirect(target: string): GateDecision {
  return { type: "redirect", target };
}

/**
 * The corresponding staff page for the signed-in role. Faculty live under /faculty (their Dashboard is the
 * cohort page at /faculty); the institute owner under /institute (Dashboard = the owner page at
 * /institute). /owner was briefly the owner's area and still maps to /institute.
 */
function staffDestination(path: string, base: StaffBase): string {
  const source = within(path, "/faculty") ? "/faculty" : within(path, "/owner") ? "/owner" : "/institute";
  let suffix = path.slice(source.length);
  if (source !== "/faculty" && within(suffix, "/owner")) suffix = suffix.slice("/owner".length); // old /institute/owner
  if (base === "/faculty") {
    if (source === "/faculty") return suffix === "/cohort" ? base : path;
    if (!suffix || suffix === "/cohort" || within(suffix, "/integrations")) return base;
    return base + suffix;
  }
  // base === "/institute" (owner)
  if (source === "/faculty") {
    if (!suffix || suffix === "/cohort") return `${base}/cohort`;
    return base + suffix;
  }
  return base + suffix;
}

function access(path: string, original: string, session: AuthIdentity | null): GateDecision {
  const student = within(path, "/student");
  const staff = within(path, "/faculty") || within(path, "/institute") || within(path, "/owner");
  if (!student && !staff) return allow;
  if (!session) return redirect(`/login?next=${encodeURIComponent(original)}`);
  if (student) return session.role === "student" ? allow : redirect(`${homeForRole(session.role)}?denied=student`);
  const base = staffBaseForRole(session.role);
  if (!base) return redirect(`${homeForRole(session.role)}?denied=${within(path, "/faculty") ? "faculty" : "admin"}`);
  const destination = staffDestination(path, base);
  const url = new URL(original, "https://demo.3ilens.test");
  return destination === path ? allow : redirect(destination + url.search + url.hash);
}

/** Pass pathname, search and hash to preserve deep links. */
export function decide(pathname: string, session: AuthIdentity | null): GateDecision {
  const rawPath = pathname.split(/[?#]/, 1)[0];
  if (!safeNext(rawPath) && !/^\/(login|signup)\/?$/.test(rawPath)) return redirect("/login");
  const url = new URL(pathname, "https://demo.3ilens.test");
  let decodedPath = url.pathname;
  for (let depth = 0; depth < 5; depth += 1) {
    const next = decodeURIComponent(decodedPath);
    if (next === decodedPath) break;
    decodedPath = next;
  }
  const path = new URL(decodedPath, url.origin).pathname.replace(/\/+$/, "") || "/";
  const original = url.pathname + url.search + url.hash;
  if (within(path, "/api") || within(path, "/_next") || within(path, "/screens")) return allow;
  // Area route handlers (key-bearing test routes, session-bound attempts) check the session themselves
  // and answer 401/403 JSON, which a fetch can read; a redirect to /login would not be.
  if (within(path, "/student/api") || within(path, "/institute/api")) return allow;
  if (!["/student", "/institute", "/faculty", "/owner"].some((area) => within(path, area)) && /\/[^/]+\.[^/]+$/.test(path)) return allow;
  if (path === "/login" || path === "/signup") {
    if (!session) return allow;
    const next = safeNext(url.searchParams.get("next"));
    if (!next || next === "/" || next === original) return redirect(homeForRole(session.role));
    const decision = decide(next, session);
    return decision.type === "redirect" ? decision : redirect(next);
  }
  if (path === "/") {
    if (intakeKeys.some((key) => url.searchParams.has(key))) {
      const destination = `${session ? staffBaseForRole(session.role) ?? "/faculty" : "/faculty"}/intake`;
      const target = destination + url.search + url.hash;
      const decision = access(destination, target, session);
      return decision.type === "redirect" ? decision : redirect(target);
    }
    return redirect(session ? homeForRole(session.role) : "/login");
  }

  let destination: string | null = null;
  const base = session ? staffBaseForRole(session.role) ?? "/faculty" : "/faculty";
  if (within(path, "/institute")) {
    destination = staffDestination(path, base);
  } else if (path === "/faculty/cohort") {
    destination = staffDestination(path, base);
  } else if (["/students", "/cohort", "/integrations", "/journey"].includes(path)) {
    destination = staffDestination(`/institute${path}`, base);
  } else if (path === "/tests" || /^\/tests\/[^/]+$/.test(path)) {
    destination = `${base}${path}`;
  } else if (path === "/mock-test" || /^\/report\/[^/]+$/.test(path) || /^\/tests\/[^/]+\/take$/.test(path)) {
    const area = session?.role === "student" ? "/student" : base;
    if (path === "/mock-test") {
      destination = `${area}/tests/new`;
    } else if (path.startsWith("/tests/")) {
      destination = `${area}${path}`;
    } else {
      destination = `${area}/reports/${path.slice("/report/".length)}`;
    }
  }
  // A path that already is the right page (the owner on /institute/...) is checked as it is; redirecting
  // it to itself would loop.
  if (destination && destination !== path) {
    const target = destination + url.search + url.hash;
    const decision = access(destination, target, session);
    return decision.type === "redirect" ? decision : redirect(target);
  }
  return access(path, original, session);
}
