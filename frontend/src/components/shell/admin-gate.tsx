import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { homeForRole } from "@/lib/auth/redirects";
import { getCurrentUser } from "@/lib/auth/session";

/** Owner and Integrations: the institute admin only (faculty land on their home with a notice). */
export async function AdminGate({ children }: { children: ReactNode }) {
  const session = await getCurrentUser();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect(`${homeForRole(session.role)}?denied=admin`);
  return <>{children}</>;
}
