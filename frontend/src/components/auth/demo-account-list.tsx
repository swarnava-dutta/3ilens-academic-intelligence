"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import { Suspense, useId } from "react";
import { useFormStatus } from "react-dom";
import { Tag, focusRing } from "@/components/ui";
import { signInAs } from "@/lib/auth/actions";
import type { DemoAccountId } from "@/lib/auth/types";
import { cn } from "@/lib/utils";
import { useLoginFill } from "./login-fill";
import { NextField } from "./next-field";
import { useRole } from "./role-context";
import { ROLE, ROLES, type RoleInfo } from "./roles";

/** What the card shows of one demo account (the server page passes these; accounts.ts is server-only). */
export interface DemoAccountView {
  id: DemoAccountId;
  roleLabel: string;
  /** What the account is for, in a few words ("Grades the NEET-A batch"). */
  job: string;
  email: string;
  password: string;
}

function AccountButton({ account, role, dimmed }: { account: DemoAccountView; role: RoleInfo; dimmed: boolean }) {
  const { pending } = useFormStatus();
  const id = useId();
  const Icon = role.icon;
  return (
    <button
      type="submit"
      aria-labelledby={`${id}-action ${id}-details`}
      aria-busy={pending || undefined}
      aria-disabled={dimmed || pending || undefined}
      className={cn(
        "group block w-full overflow-hidden rounded-panel border bg-panel text-left shadow-panel",
        "transition-[border-color,background-color,opacity] duration-150 ease-out",
        focusRing,
        dimmed
          ? "cursor-default border-line opacity-50"
          : pending
            ? "cursor-progress border-kpi-icon/60"
            : "cursor-pointer border-line hover:border-kpi-icon/60",
      )}
    >
      <span id={`${id}-details`} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-3 px-3 py-3">
        <span aria-hidden className="grid size-10 place-items-center rounded-full border border-accent-50 bg-kpi text-kpi-icon">
          <Icon className="size-5" strokeWidth={1.75} />
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Tag tone="info" className="font-semibold">
              {account.roleLabel}
            </Tag>
            <span className="text-dense text-fg-muted">
              <span className="sr-only">: </span>
              {account.job}
            </span>
          </span>
          <span className="mt-1.5 flex flex-col items-start gap-0.5 font-mono text-xs text-fg-muted min-[480px]:flex-row min-[480px]:items-center min-[480px]:gap-x-2.5 [font-variant-ligatures:none]">
            <span className="whitespace-nowrap">
              <span className="sr-only">. Email </span>
              {account.email}
            </span>
            <span aria-hidden className="hidden h-3 w-px bg-border min-[480px]:block" />
            <span className="whitespace-nowrap">
              <span className="sr-only">, password </span>
              {account.password}
            </span>
          </span>
        </span>
      </span>
      <span
        className={cn(
          "flex min-h-11 items-center justify-between gap-3 border-t border-line-soft px-3 text-sm font-semibold text-primary",
          "transition-colors duration-150 ease-out",
          dimmed ? "bg-accent-50/50" : pending ? "bg-accent-50" : "bg-accent-50/50 group-hover:bg-accent-50 group-hover:text-primary-hover",
        )}
      >
        <span id={`${id}-action`}>Use the {role.noun} demo</span>
        <span aria-hidden className="grid size-5 place-items-center">
          {pending ? (
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={2} />
          ) : (
            <ArrowRight
              className="size-[18px] transition-transform duration-200 ease-out group-hover:translate-x-[3px] motion-reduce:transition-none"
              strokeWidth={1.75}
            />
          )}
        </span>
      </span>
    </button>
  );
}

/**
 * The demo account of the role chosen in the tabs, on /login above the email form: the role as a
 * pill, what it is for, its email and password in mono, and "Use the <role> demo". One click signs in
 * (the signInAs server action, which also works without JavaScript): the details go into the form
 * below and the card shows a spinner (a card shown meanwhile for another role is dimmed). With ?next=,
 * the sign-in carries it. The other roles' accounts are one tab away.
 */
export function DemoAccountList({ accounts }: { accounts: readonly DemoAccountView[] }) {
  const { chosen, choose } = useLoginFill();
  const { role } = useRole();
  const info = ROLE[role];
  const account = accounts.find((item) => item.id === info.account) ?? accounts[0];
  const accountRole = ROLES.find((item) => item.account === account.id) ?? info;
  return (
    <section aria-labelledby="demo-accounts-title">
      <div className="flex items-baseline justify-between gap-4 border-b border-line-soft pb-1.5">
        <h2 id="demo-accounts-title" className="text-base font-bold tracking-[-0.02em] text-heading">
          Demo Account
        </h2>
        <p className="text-xs text-fg-muted">The password is public</p>
      </div>
      <form
        key={account.id}
        action={signInAs.bind(null, account.id, undefined)}
        onSubmit={(event) => {
          if (chosen) {
            event.preventDefault(); // one sign-in at a time
            return;
          }
          choose(account);
        }}
        className="mt-3"
      >
        <Suspense fallback={null}>
          <NextField />
        </Suspense>
        <AccountButton account={account} role={accountRole} dimmed={chosen !== null && chosen !== account.id} />
      </form>
    </section>
  );
}
