import { getCurrentUser } from "@/lib/auth/session";

const TIME = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

/**
 * When this browser's sign-in runs out ("9 Dec, 12:45 pm IST"), from the session cookie. Reads the
 * request, so render it inside <Suspense>.
 */
export async function SessionEnds() {
  const session = await getCurrentUser();
  if (!session) return null;
  return <span className="whitespace-nowrap tabular-nums">{TIME.format(new Date(session.expiresAt * 1000))} IST</span>;
}
