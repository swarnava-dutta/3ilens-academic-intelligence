import { apiSession, backendUrl, relay } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function GET(request: Request) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  const status = new URL(request.url).searchParams.get("status") ?? "pending";
  return relay(fetch(backendUrl(`/api/students/${encodeURIComponent(session.studentKey ?? "")}/actions`, { status }), {
    headers: internalHeaders(session), cache: "no-store",
  }));
}

export async function POST(request: Request) {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  return relay(fetch(backendUrl(`/api/students/${encodeURIComponent(session.studentKey ?? "")}/actions`), {
    method: "POST", headers: { "Content-Type": "application/json", ...internalHeaders(session) },
    body: await request.text(), cache: "no-store",
  }));
}
