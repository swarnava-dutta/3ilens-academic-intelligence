import { ChevronRight } from "lucide-react";
import { DEMO_ACCOUNTS } from "@/lib/auth/accounts";
import type { DemoAccountId } from "@/lib/auth/types";
import { focusRing } from "@/components/ui";
import { cn } from "@/lib/utils";
import { DemoAccountList, type DemoAccountView } from "./demo-account-list";
import { ROLES } from "./roles";

/** What each account is for, in the words of the area it lands in. */
const JOB: Record<DemoAccountId, string> = {
  student: "Tests, reports and a study plan",
  faculty: "Grades the NEET-A batch",
  admin: "Owner dashboard and faculty pages",
};

/**
 * The demo accounts of /login (demo-account-list.tsx shows the chosen role's), from the hardcoded
 * list in accounts.ts, each named as its role tab names it (the admin is the Institute Owner).
 */
export function DemoAccounts() {
  const accounts: DemoAccountView[] = DEMO_ACCOUNTS.map((account) => ({
    id: account.id,
    roleLabel: ROLES.find((role) => role.account === account.id)?.label ?? account.roleLabel,
    job: JOB[account.id],
    email: account.email,
    password: account.password,
  }));
  return <DemoAccountList accounts={accounts} />;
}

/** The rule between the demo accounts and the email form. */
export function OrDivider({ children }: { children: string }) {
  return (
    <p className="my-5 flex items-center gap-4 text-dense text-fg-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
      {children}
    </p>
  );
}

/** Under the sign-in form: what this demo sign-in does and does not do, folded away. */
export function DemoAbout() {
  return (
    <details className="group mt-6 border-t border-line-soft pt-3">
      <summary
        className={cn(
          "-ml-1 inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-control px-1 text-sm font-semibold text-heading transition-colors duration-150 ease-out hover:text-primary [&::-webkit-details-marker]:hidden",
          focusRing,
        )}
      >
        <ChevronRight
          className="size-4 shrink-0 text-kpi-icon transition-transform duration-150 ease-out group-open:rotate-90 motion-reduce:transition-none"
          strokeWidth={1.75}
          aria-hidden
        />
        About the demo sign-in
      </summary>
      <ul className="mt-1 list-disc space-y-1.5 pl-[1.625rem] text-dense text-fg-muted marker:text-kpi-icon">
        <li>The three accounts share one demo institute, with sample batches, students and graded papers.</li>
        <li>Signing in decides which pages you see. It does not yet protect the data behind them.</li>
        <li>There is no password reset, mobile OTP check or lock after wrong attempts.</li>
        <li>A sign-in lasts 8 hours in this browser, or until you sign out.</li>
        <li>This is a proof of concept: the data is local and WhatsApp delivery is simulated.</li>
      </ul>
    </details>
  );
}
