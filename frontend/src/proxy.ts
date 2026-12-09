import { NextResponse, type NextRequest } from "next/server";
import { resolveSessionToken } from "@/lib/auth/accounts";
import { decide } from "@/lib/auth/gate";
import { SESSION_COOKIE_NAME } from "@/lib/auth/token";

/**
 * Request-time routing for the demo sign-in (Next 16 renamed middleware to proxy). A quick check of the
 * signed session cookie only: it sends signed-out visitors to /login?next=..., keeps each role in its
 * own area (/student, /faculty, /owner), and maps every old URL (/institute, /,
 * /students, /cohort, /report/:id, /tests/..., /mock-test, /owner, /integrations, /journey) to its new
 * home with the query kept. The area layouts check the session again before rendering.
 */
export async function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.searchParams.delete("_rsc"); // the router's cache-busting param never belongs in a ?next= link
  const session = await resolveSessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const decision = decide(url.pathname + url.search + url.hash, session);
  if (decision.type === "allow") {
    const headers = new Headers(request.headers);
    headers.set("x-3ilens-path", url.pathname + url.search + url.hash);
    return NextResponse.next({ request: { headers } });
  }
  return NextResponse.redirect(new URL(decision.target, request.url), 307);
}

export const config = {
  // Skip build assets, image optimisation and files served from public/ (icons, screenshots).
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|screens/|.*\\.(?:png|jpe?g|gif|svg|webp|ico|css|js|map|txt|woff2?)$).*)"],
};
