import { apiSession, backendUrl, relay } from "@/lib/auth/api-guard";
import { internalHeaders } from "@/lib/auth/internal";

export async function GET() {
  const session = await apiSession(["student"]);
  if (session instanceof Response) return session;
  return relay(fetch(backendUrl("/api/me/submissions"), {
    headers: internalHeaders(session), cache: "no-store",
  }));
}
