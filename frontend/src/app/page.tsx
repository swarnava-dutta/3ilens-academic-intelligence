import { redirect } from "next/navigation";

/**
 * There is no landing page. src/proxy.ts sends "/" to the signed-in user's home, or old Intake links
 * (/?status=...) to /institute/intake; anything that reaches this page goes to sign-in.
 */
export default function RootPage() {
  redirect("/login");
}
