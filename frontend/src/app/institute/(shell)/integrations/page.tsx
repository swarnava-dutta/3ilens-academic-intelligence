import { redirect } from "next/navigation";

/** Data & exports is no longer a page: its technical settings are on Settings. */
export default function IntegrationsPage() {
  redirect("/institute/settings#technical");
}
