import { apiError, apiSession, backendUrl, relay } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function GET() {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  return relay(fetch(backendUrl("/api/tests", { origin: "student", student_key: session.studentKey ?? "" }), {
    headers: internalHeaders(session), cache: "no-store",
  }));
}

export async function POST(request: Request) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  let input: Record<string, unknown>;
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    input = value as Record<string, unknown>;
  } catch {
    return apiError(422, "The test request could not be read. Try again.", "invalid_request");
  }
  return relay(fetch(backendUrl("/api/tests", { for: "student" }), {
    method: "POST", headers: { "Content-Type": "application/json", ...internalHeaders(session) },
    body: JSON.stringify({ ...input, origin: "student", student_key: session.studentKey }), cache: "no-store",
  }));
}
