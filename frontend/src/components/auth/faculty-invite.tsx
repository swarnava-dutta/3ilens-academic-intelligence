"use client";

import { ArrowRight, Send } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useId } from "react";
import { LinkButton, link } from "@/components/ui";
import { useRole } from "./role-context";
import { authHref, roleTabId } from "./roles";

const STEPS: readonly { title: string; text: string }[] = [
  { title: "Your institute adds you", text: "The institute owner adds your name and email." },
  { title: "You get an invite", text: "An email link to join your institute." },
  { title: "Set your password", text: "Then sign in and grade your batches." },
];

/**
 * The Faculty tab of /signup. Teachers do not sign themselves up: their institute adds them. So no
 * form here, just the three steps, the faculty demo account (on /login, keeping ?next=), and a pointer
 * to the Institute Owner tab for whoever sets the institute up.
 */
export function FacultyInvite() {
  const { setRole } = useRole();
  const next = useSearchParams().get("next");
  const titleId = useId();

  function toOwner() {
    setRole("owner");
    document.getElementById(roleTabId("owner"))?.focus();
  }

  return (
    <section aria-labelledby={titleId}>
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full border border-accent-50 bg-kpi text-kpi-icon">
          <Send className="size-5" strokeWidth={1.75} />
        </span>
        <h2 id={titleId} className="text-lg/6 font-bold tracking-[-0.02em] text-heading">
          Your institute invites you
        </h2>
      </div>
      <ol className="mt-4 rounded-panel border border-panel-border bg-panel-plan px-4 py-1">
        {STEPS.map(({ title, text }, index) => (
          <li key={title} className="flex items-start gap-3 border-t border-line-soft py-3 first:border-t-0">
            <span
              aria-hidden
              className="mt-px grid size-6 shrink-0 place-items-center rounded-full bg-plan-rank text-xs font-bold text-plan-rank-foreground"
            >
              {index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm/5 font-bold text-heading">{title}</span>
              <span className="mt-0.5 block text-dense text-fg-muted">{text}</span>
            </span>
          </li>
        ))}
      </ol>
      <LinkButton
        href={authHref("/login", "faculty", next)}
        variant="primary"
        iconEnd={ArrowRight}
        className="mt-5 h-11 w-full px-5 text-sm sm:h-11 interactive:active:translate-y-px motion-reduce:transform-none"
      >
        Try the faculty demo
      </LinkButton>
      <p className="mt-4 text-sm text-fg-muted">
        Setting up an institute?{" "}
        <button type="button" onClick={toOwner} className={link}>
          Use the Institute Owner tab
        </button>
      </p>
    </section>
  );
}
