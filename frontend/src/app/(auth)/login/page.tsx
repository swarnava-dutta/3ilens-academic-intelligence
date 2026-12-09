import type { Metadata } from "next";
import { Suspense } from "react";
import { DemoAbout, DemoAccounts, OrDivider } from "@/components/auth/demo-accounts";
import { LoginFillProvider } from "@/components/auth/login-fill";
import { LoginForm } from "@/components/auth/login-form";
import { NextNotice } from "@/components/auth/next-notice";
import { RoleProvider } from "@/components/auth/role-context";
import { RoleShowcase } from "@/components/auth/role-showcase";
import { RoleTabs, RoleText } from "@/components/auth/role-tabs";
import { roleFor } from "@/components/auth/roles";
import { SwitchLink } from "@/components/auth/switch-link";
import { AuthShell } from "@/components/shell/auth-shell";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to the 3iLens demo as a student, a faculty member or an institute owner.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The role tabs first (?role=, or the area ?next= leads to), then that role's demo account (one
 * click), then the email form, then what the demo does not do. The navy rail follows the role.
 */
export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={null}>
      <Login searchParams={searchParams} />
    </Suspense>
  );
}

async function Login({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return (
    <RoleProvider initial={roleFor(params.role, params.next)}>
      <LoginFillProvider>
        <AuthShell
          title="Sign in"
          description={
            <RoleText
              text={{
                student: "Sign in to your student account.",
                faculty: "Sign in to your faculty account.",
                owner: "Sign in to your institute owner account.",
              }}
            />
          }
          corner={
            <>
              <span className="hidden min-[480px]:inline">New to 3iLens?</span>
              <SwitchLink to="/signup">Create a demo account</SwitchLink>
            </>
          }
          panel={<RoleShowcase />}
          tabs={<RoleTabs label="Sign in as" />}
        >
          <Suspense fallback={null}>
            <NextNotice />
          </Suspense>
          <DemoAccounts />
          <OrDivider>or with email</OrDivider>
          <LoginForm />
          <DemoAbout />
        </AuthShell>
      </LoginFillProvider>
    </RoleProvider>
  );
}
