"use client";

import { LogOut } from "lucide-react";
import { useFormStatus } from "react-dom";
import { signOut } from "@/lib/auth/actions";
import { Button } from "@/components/ui";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" icon={LogOut} busy={pending}>
      Sign out
    </Button>
  );
}

/** Sign out as a form that posts the server action (never a link: a prefetched link would sign people out). */
export function SignOutButton() {
  return (
    <form action={signOut}>
      <Submit />
    </form>
  );
}
