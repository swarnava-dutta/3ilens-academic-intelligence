import { staffRoutes } from "@/lib/staff-routes";

// Path builders for every page of the role areas. src/proxy.ts maps the old URLs (/, /students,
// /cohort, /report/:id, /tests/..., /mock-test, /owner, /integrations, /journey) here; new links use
// these instead. Staff pages open a report in the teacher view; a student's own report has no view.

function withQuery(path: string, query: Record<string, string | number | null | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== "") params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

const id = (value: number | string) => encodeURIComponent(String(value));

export const routes = {
  login: (next?: string) => withQuery("/login", { next }),
  signup: "/signup",
  student: {
    home: "/student",
    tests: "/student/tests",
    newTest: "/student/tests/new",
    /** Sitting a test online; ?assignment ties the attempt to a batch assignment. */
    take: (testId: number | string, assignment?: number | null) =>
      withQuery(`/student/tests/${id(testId)}/take`, { assignment }),
    upload: "/student/upload",
    testUpload: (testId: number | string) => `/student/tests/${id(testId)}/upload`,
    reports: "/student/reports",
    report: (submissionId: number | string, version?: number | null) =>
      withQuery(`/student/reports/${id(submissionId)}`, { version }),
    plan: "/student/plan",
    progress: "/student/progress",
    account: "/student/account",
    help: "/student/help",
  },
  /** @deprecated Use useStaffRoutes() in staff components; this is the session-free faculty fallback. */
  institute: staffRoutes("/faculty"),
} as const;
