import type { Metadata } from "next";
import { Suspense } from "react";
import { InstituteSettings, type AccountRow } from "@/components/account/institute-settings";
import { SessionEnds } from "@/components/account/session-ends";
import { Skeleton } from "@/components/ui";
import { DEMO_ACCOUNTS } from "@/lib/auth/accounts";

export const metadata: Metadata = { title: "Settings" };

/** The demo accounts without their passwords (only /login shows those). */
const ACCOUNTS: AccountRow[] = DEMO_ACCOUNTS.map(({ id, roleLabel, name, email }) => ({ id, roleLabel, name, email }));

export default function Page() {
  return (
    <InstituteSettings
      accounts={ACCOUNTS}
      sessionEnds={
        <Suspense fallback={<Skeleton className="h-4 w-32" />}>
          <SessionEnds />
        </Suspense>
      }
    />
  );
}
