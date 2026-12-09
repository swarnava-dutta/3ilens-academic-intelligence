"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  CircleCheck,
  CircleDot,
  CircleMinus,
  Route,
  TriangleAlert,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { KpiBand, type KpiChangeTone, type KpiItem } from "@/components/ui/kpi-band";
import { PageHeader } from "@/components/ui/page-header";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { PocLink } from "./poc-link";
import { btn, focusRing, type Tone } from "@/components/ui/styles";
import { Tag } from "@/components/ui/tag";
import { cn } from "@/lib/utils";
import { JOURNEY_STEPS, POC_STATUS_LABEL, type PocStatus } from "./steps";

/** Status tags and the coverage captions share the same meaning and tone. */
const STATUS_LOOK: Record<PocStatus, { tone: Tone; icon: LucideIcon; kpi: KpiChangeTone; note: string }> = {
  implemented: {
    tone: "ok",
    icon: CircleCheck,
    kpi: "ok",
    note: "Works as designed",
  },
  stand_in: {
    tone: "info",
    icon: CircleDot,
    kpi: "neutral",
    note: "Works, on simpler technology",
  },
  mocked: {
    tone: "warn",
    icon: TriangleAlert,
    kpi: "warn",
    note: "Shown, not built",
  },
  out_of_scope: {
    tone: "neutral",
    icon: CircleMinus,
    kpi: "neutral",
    note: "Not part of this proof of concept",
  },
};

function StatusTag({ status }: { status: PocStatus }) {
  const look = STATUS_LOOK[status];
  return (
    <Tag tone={look.tone} icon={look.icon} title={POC_STATUS_LABEL[status]} className="min-w-0 max-w-full shrink-0">
      <span className="truncate">{POC_STATUS_LABEL[status]}</span>
    </Tag>
  );
}

function stepHref(staff: ReturnType<typeof staffRoutes>, id: string): string {
  return `${staff.journey}?step=${id}`;
}

/** One row of the design table: the term in the light-blue header cell, the value beside it (above it on phones). */
function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid border-b border-border-soft last:border-b-0 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="bg-table-head px-2.5 py-2 text-xs font-bold text-table-head-foreground">{term}</dt>
      <dd className="min-w-0 px-2.5 py-2 text-dense leading-[1.5] wrap-anywhere text-fg">{children}</dd>
    </div>
  );
}

/**
 * Coverage: how many of the twelve steps this proof of concept implements, stands in for or mocks, as
 * the summary band. The steps themselves are listed once, in the step list.
 */
function Coverage({ counts }: { counts: Record<PocStatus, number> }) {
  const shown = (Object.keys(counts) as PocStatus[]).filter((k) => counts[k] > 0);
  const items: KpiItem[] = shown.map((k) => ({
    label: POC_STATUS_LABEL[k],
    value: counts[k],
    unit: `/${JOURNEY_STEPS.length}`,
    icon: STATUS_LOOK[k].icon,
    caption: STATUS_LOOK[k].note,
    captionTone: STATUS_LOOK[k].kpi,
  }));
  return (
    <KpiBand
      label="Proof of concept coverage"
      intro={{
        title: "Coverage",
        description: "What this proof of concept does across the twelve hand-offs",
        note: "Steps by their main status",
      }}
      items={items}
      className="mb-3"
    />
  );
}

/** Every step keeps its original number, including in the short list around the current step. */
function StepList({ index, indexes }: { index: number; indexes: number[] }) {
  const staff = useStaffRoutes();
  return (
    <ol className="divide-y divide-border-soft">
      {indexes.map((i) => {
        const s = JOURNEY_STEPS[i];
        const active = i === index;
        return (
          <li key={s.id} value={i + 1}>
            <Link
              href={stepHref(staff, s.id)}
              scroll={false}
              aria-current={active ? "step" : undefined}
              className={cn(
                "grid min-h-11 grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2.5 rounded-control px-2 py-2 transition-colors duration-150 ease-out",
                focusRing,
                "focus-visible:-outline-offset-3",
                active ? "bg-primary-soft" : "hover:bg-sunken",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-6 place-items-center rounded-full text-xs font-bold tabular-nums",
                  active ? "bg-primary-gradient text-primary-foreground" : "bg-plan-rank text-plan-rank-foreground",
                )}
              >
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className={cn("block max-w-[30ch] text-dense text-balance wrap-anywhere", active ? "font-bold text-heading" : "font-semibold text-fg")}>
                  <span className="sr-only">Step {i + 1}: </span>
                  {s.title}
                </span>
                <span className="mt-1 flex flex-wrap gap-2">
                  <StatusTag status={s.poc.status} />
                  {s.poc.secondary ? <StatusTag status={s.poc.secondary} /> : null}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

function JourneyNavigation({ index }: { index: number }) {
  const start = Math.min(Math.max(index - 2, 0), JOURNEY_STEPS.length - 5);
  const nearby = Array.from({ length: 5 }, (_, offset) => start + offset);
  const all = JOURNEY_STEPS.map((_, i) => i);

  return (
    <Panel title="Journey Steps" icon={Workflow} bodyClassName="px-1.5 pb-1.5 sm:px-2 sm:pb-2">
      <nav aria-label="Journey steps">
        <p className="px-2 pb-2 text-xs text-fg-muted">
          <span className="whitespace-nowrap tabular-nums">Step {index + 1} of {JOURNEY_STEPS.length}</span>
          {" · Nearby steps"}
        </p>
        <StepList index={index} indexes={nearby} />
        <details className="group mt-2 border-t border-border-soft pt-2">
          <summary className={cn("flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-control px-2 text-sm font-semibold text-heading hover:bg-sunken [&::-webkit-details-marker]:hidden", focusRing)}>
            <span className="shrink-0 whitespace-nowrap">View All {JOURNEY_STEPS.length} Steps</span>
            <ChevronDown className="size-4 shrink-0 text-kpi-icon transition-transform group-open:rotate-180 motion-reduce:transition-none" strokeWidth={1.75} aria-hidden />
          </summary>
          <StepList index={index} indexes={all} />
        </details>
      </nav>
    </Panel>
  );
}

/**
 * The 12-step walkthrough: the coverage band, then the step list beside the selected step (the
 * proposed design and "In this proof of concept" with a deep link) and Previous / Next. Navigation
 * is plain links to ?step=<id>, so it works without JavaScript and in the Suspense fallback.
 */
export function JourneyExplorer({ activeIndex }: { activeIndex: number }) {
  const staff = useStaffRoutes();
  const index = Math.min(Math.max(activeIndex, 0), JOURNEY_STEPS.length - 1);
  const step = JOURNEY_STEPS[index];
  const prev = index > 0 ? JOURNEY_STEPS[index - 1] : null;
  const next = index < JOURNEY_STEPS.length - 1 ? JOURNEY_STEPS[index + 1] : null;
  const hasCaveat = step.poc.status === "mocked" || step.poc.status === "out_of_scope" || step.poc.secondary === "mocked";
  const counts = JOURNEY_STEPS.reduce<Record<PocStatus, number>>(
    (acc, s) => {
      acc[s.poc.status] += 1;
      return acc;
    },
    { implemented: 0, stand_in: 0, mocked: 0, out_of_scope: 0 },
  );

  return (
    <div className="flex min-w-0 flex-col">
      <PageHeader
        title="How It Works"
        description="The twelve hand-offs from onboarding to the learning loop, and what this proof of concept does at each."
      />

      <Coverage counts={counts} />

      <div className="grid gap-3 min-[1101px]:grid-cols-[19rem_minmax(0,1fr)] min-[1101px]:items-start">
        <details className="group min-w-0 min-[1101px]:hidden">
          <summary className={cn(btn.secondary, "h-11 w-full min-w-0 max-w-full cursor-pointer list-none justify-between [&::-webkit-details-marker]:hidden")}>
            <span className="min-w-0 flex-1 truncate text-left">Journey Steps</span>
            <span className="shrink-0 whitespace-nowrap text-xs tabular-nums">Step {index + 1}/{JOURNEY_STEPS.length}</span>
            <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" strokeWidth={1.75} aria-hidden />
          </summary>
          <nav aria-label="Journey steps" className="mt-2 min-w-0 rounded-panel border border-panel-border bg-panel p-1.5 shadow-panel">
            <StepList index={index} indexes={JOURNEY_STEPS.map((_, i) => i)} />
          </nav>
        </details>
        <div className="hidden min-w-0 min-[1101px]:sticky min-[1101px]:top-[calc(var(--shell-top)+1rem)] min-[1101px]:block">
          <JourneyNavigation index={index} />
        </div>

        {/* Selected step */}
        <Panel
          titleId="journey-step-title"
          title="Current Step"
          icon={Route}
          description={<>
            <span className="whitespace-nowrap tabular-nums">Step {index + 1} of {JOURNEY_STEPS.length}</span>
            <span className="mt-0.5 block wrap-anywhere">Who acts: {step.person}</span>
          </>}
          actions={
            <span className="flex flex-wrap gap-2">
              <StatusTag status={step.poc.status} />
              {step.poc.secondary ? <StatusTag status={step.poc.secondary} /> : null}
            </span>
          }
          flush
        >
          <div className="flex flex-col gap-3 px-3 pb-3 sm:px-4 sm:pb-4">
            <div className="max-w-reading">
              <h4 className="max-w-[38ch] text-balance text-xl leading-snug font-bold text-heading wrap-anywhere">{step.title}</h4>
              <p className="mt-2 text-sm leading-[1.5] text-fg wrap-anywhere">{step.summary}</p>
            </div>

            <Notice tone={hasCaveat ? "warn" : "info"} title="Proof of Concept">
              <p className="mt-1 max-w-reading wrap-anywhere">{step.poc.text}</p>
              {step.poc.href ? <PocLink href={step.poc.href(staff)} label={step.poc.linkLabel ?? "Open"} /> : null}
            </Notice>

            <details className="group">
              <summary className={cn("mb-1.5 flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-control px-2 text-sm font-bold text-heading hover:bg-sunken [&::-webkit-details-marker]:hidden", focusRing)}>
                <span className="shrink-0 whitespace-nowrap">Production Design</span>
                <ChevronDown className="size-4 shrink-0 text-kpi-icon transition-transform group-open:rotate-180 motion-reduce:transition-none" strokeWidth={1.75} aria-hidden />
              </summary>
              <Notice tone="warn" title="Proposed Architecture" className="mb-2">
                <p>The inputs, mechanics and gates below describe the production design.</p>
              </Notice>
              <dl className="overflow-hidden rounded-control border border-border-soft">
                <Row term="Input">{step.input}</Row>
                <Row term="Processing">
                  <ol className="list-decimal space-y-1 pl-5 marker:text-fg-muted">
                    {step.mechanics.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ol>
                </Row>
                <Row term="Output">{step.output}</Row>
                <Row term="API Contract">
                  <code className="font-mono text-xs wrap-anywhere text-fg">{step.api}</code>
                </Row>
                <Row term="Gate">{step.gate}</Row>
                <Row term="V5 Wireframe Action">{step.action}</Row>
              </dl>
            </details>
          </div>

          <div className="grid grid-cols-2 items-start gap-2 border-t border-border-soft px-3 py-3 sm:gap-3 sm:px-4">
            {prev ? (
              <div className="min-w-0">
                <Link href={stepHref(staff, prev.id)} scroll={false} aria-label={`Previous step: ${prev.title}`} className={cn(btn.secondary, "h-11 w-full max-w-full")}>
                  <ArrowLeft className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                  Previous
                </Link>
                <p className="mt-1.5 text-xs leading-snug text-fg-muted wrap-anywhere">{prev.title}</p>
              </div>
            ) : (
              <span />
            )}
            {next ? (
              <div className="min-w-0">
                <Link href={stepHref(staff, next.id)} scroll={false} aria-label={`Next step: ${next.title}`} className={cn(btn.primary, "h-11 w-full max-w-full")}>
                  Next
                  <ArrowRight className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                </Link>
                <p className="mt-1.5 text-xs leading-snug text-fg-muted wrap-anywhere">{next.title}</p>
              </div>
            ) : (
              <Link href={stepHref(staff, JOURNEY_STEPS[0].id)} scroll={false} className={cn(btn.secondary, "h-11 w-full max-w-full")}>
                Back to Step 1
              </Link>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
