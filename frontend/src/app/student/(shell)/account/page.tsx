import type { Metadata } from "next";
import { Suspense } from "react";
import { SessionEnds } from "@/components/account/session-ends";
import { StudentAccount } from "@/components/account/student-account";
import { Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Account" };

export default function Page() {
  return (
    <StudentAccount
      sessionEnds={
        <Suspense fallback={<Skeleton className="h-4 w-32" />}>
          <SessionEnds />
        </Suspense>
      }
    />
  );
}
