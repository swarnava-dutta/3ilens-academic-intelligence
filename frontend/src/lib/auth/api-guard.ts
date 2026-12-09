import "server-only";

import { getSession } from "./session";
import type { AuthRole, AuthSession } from "./types";

/**
 * Route handlers under /student/api and /institute/api stand between the browser and the open FastAPI
 * backend for the few calls a session must gate: the answer key (JSON or PDF) for staff, and online
 * attempts bound to the signed-in student. PoC limit: the backend itself has no sessions, so a caller
 * that skips the web app can still reach it on :8000.
 */
const BACKEND_URL = (
  process.env.API_INTERNAL_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export function backendUrl(path: string, query?: Record<string, string>): string {
  const search = query ? `?${new URLSearchParams(query).toString()}` : "";
  return `${BACKEND_URL}${path}${search}`;
}

/** The same `{detail, code}` body the FastAPI errors use, so lib/api's errorMessage reads it. */
export function apiError(status: number, detail: string, code: string): Response {
  return Response.json({ detail, code }, { status, headers: { "Cache-Control": "no-store" } });
}

/** The session when its role is allowed, otherwise the 401 or 403 response to return. */
export async function apiSession(roles: readonly AuthRole[]): Promise<AuthSession | Response> {
  const session = await getSession();
  if (!session) return apiError(401, "Your session has ended. Sign in again to continue.", "not_signed_in");
  if (!roles.includes(session.role)) {
    return roles.includes("student")
      ? apiError(403, "Only a signed-in student can do this.", "students_only")
      : apiError(403, "Answer keys are available to institute staff only.", "staff_only");
  }
  return session;
}

/** A saved test id from the URL (digits only), or null. */
export function testId(value: string): string | null {
  return /^\d{1,9}$/.test(value) ? value : null;
}

/** Pass the backend's answer through: status, body and the headers a download needs. */
export async function relay(upstream: Promise<Response>): Promise<Response> {
  let response: Response;
  try {
    response = await upstream;
  } catch {
    return apiError(502, "Cannot reach the 3iLens API. Is the FastAPI server running?", "api_unreachable");
  }
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const name of ["content-type", "content-disposition"]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers });
}
