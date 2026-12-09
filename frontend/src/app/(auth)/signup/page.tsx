import type { Metadata } from "next";
import { Suspense } from "react";
import { RoleProvider } from "@/components/auth/role-context";
import { RoleShowcase } from "@/components/auth/role-showcase";
import { RoleTabs, RoleText } from "@/components/auth/role-tabs";
import { roleFor } from "@/components/auth/roles";
import { SignupArea } from "@/components/auth/signup-area";
import { SwitchLink } from "@/components/auth/switch-link";
import { AuthShell } from "@/components/shell/auth-shell";

export const metadata: Metadata = {
  title: "Start the demo",
  description: "Create a demo account for 3iLens as a student or an institute owner. What you enter stays in this browser.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The role tabs first (?role=, or the area ?next= leads to): a student or an institute owner gets the
 * simulated two-step sign-up, faculty learn that their institute invites them. The navy rail follows.
 */
export default function SignupPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={null}>
      <Signup searchParams={searchParams} />
    </Suspense>
  );
}

async function Signup({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return (
    <RoleProvider initial={roleFor(params.role, params.next)}>
      <AuthShell
        title="Start the demo"
        description={
          <RoleText
            text={{
              student: "Create a student account in two steps. What you enter stays in this browser.",
              faculty: "Faculty join through their institute. In this demo, use the faculty account.",
              owner: "Set up your institute in two steps. What you enter stays in this browser.",
            }}
          />
        }
        corner={
          <>
            <span className="hidden min-[480px]:inline">Have an account?</span>
            <SwitchLink to="/login">Sign in</SwitchLink>
          </>
        }
        panel={<RoleShowcase />}
        tabs={<RoleTabs label="Sign up as" />}
      >
        <SignupArea />
      </AuthShell>
    </RoleProvider>
  );
}
