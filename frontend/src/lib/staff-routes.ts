import type { AuthRole } from "@/lib/auth/types";

/** Faculty live under /faculty; the institute owner (role admin) under /institute. */
export type StaffBase = "/faculty" | "/institute";

export function staffBaseForRole(role: AuthRole): StaffBase | null {
  if (role === "faculty") return "/faculty";
  if (role === "admin") return "/institute";
  return null;
}

function withQuery(path: string, query: Record<string, string | number | null | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== "") params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

const id = (value: number | string) => encodeURIComponent(String(value));

export function staffRoutes(base: StaffBase) {
  return {
    home: base,
    overview: `${base}/overview`,
    intake: (query: { test?: number | string | null; status?: string | null; batch_id?: number | null } = {}) =>
      withQuery(`${base}/intake`, query),
    tests: `${base}/tests`,
    newTest: `${base}/tests/new`,
    test: (testId: number | string) => `${base}/tests/${id(testId)}`,
    take: (testId: number | string) => `${base}/tests/${id(testId)}/take`,
    reports: `${base}/reports`,
    report: (submissionId: number | string, options: { view?: "teacher" | "student"; version?: number | null; hash?: string } = {}) =>
      withQuery(`${base}/reports/${id(submissionId)}`, { view: options.view ?? "teacher", version: options.version }) +
      (options.hash ? `#${options.hash.replace(/^#/, "")}` : ""),
    students: (query: { batch_id?: number | null; urgency?: string | null } = {}) => withQuery(`${base}/students`, query),
    cohort: (query: { batch_id?: number | null; rubric_id?: number | null; tab?: string | null; chapter?: string | null } = {}) =>
      withQuery(base === "/faculty" ? base : `${base}/cohort`, query),
    owner: "/institute",
    integrations: "/institute/settings#technical",
    journey: `${base}/journey`,
    settings: `${base}/settings`,
    help: `${base}/help`,
  } as const;
}
