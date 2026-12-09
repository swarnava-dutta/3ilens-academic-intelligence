import type { Metadata } from "next";
import { House } from "lucide-react";
import { LinkButton } from "@/components/ui";
import { AuthShell } from "@/components/shell/auth-shell";

export const metadata: Metadata = { title: "Page not found" };

/** Any URL with no page. "/" sends a signed-in user to their own home, everyone else to sign-in. */
export default function NotFound() {
  return (
    <AuthShell title="This page does not exist" description="The link may be wrong, or the page has moved.">
      <LinkButton href="/" variant="primary" icon={<House className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />}>
        Go to your home page
      </LinkButton>
    </AuthShell>
  );
}
