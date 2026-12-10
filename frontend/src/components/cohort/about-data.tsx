"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { RubricVersionsPanel } from "@/components/rubrics/rubric-versions";
import { plural } from "@/lib/format";
import type { Cohort } from "@/lib/types";
import { Database } from "lucide-react";
import { link, Panel } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { ToastMessage } from "./dialog";
import { progressOf } from "./overview";
import { COHORT_URGENCY_RULE, RETEACH_LINE, RETEACH_RULE, TONES, type Tone } from "./format";

const H3 = "text-sm font-semibold text-heading";

function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return s ? `${m} min ${s} s` : `${m} min`;
}

/**
 * Everything about where the numbers come from, closed by default: demo provenance, sheets not
 * counted, the answer key (fix it and re-grade), reading quality and AI cost of live sheets, and
 * the rules behind urgency, mastery bands and the re-teach line.
 */
export function AboutData({
  cohort,
  open,
  onToggle,
  focusKey,
  onRerunQueued,
  onToast,
}: {
  cohort: Cohort;
  open: boolean;
  onToggle: (open: boolean) => void;
  /** Bumped to scroll to the answer key (Check the key, ?key=open). */
  focusKey: number;
  onRerunQueued: () => Promise<void> | void;
  onToast: (toast: ToastMessage) => void;
}) {
  const staff = useStaffRoutes();
  const keyRef = useRef<HTMLElement>(null);
  const scope = cohort.scope;
  // Every sheet in scope (any status, before the one-per-student rule); older APIs: the v1 counts.
  const demo = scope?.demo_sheets ?? cohort.demo_count ?? 0;
  const total = scope?.sheets_in_scope ?? demo + (cohort.real_count ?? 0);
  const live = total - demo;
  const superseded = scope?.mode === "sitting" ? scope.superseded ?? [] : [];
  const held = cohort.excluded?.review ?? [];
  const failed = cohort.excluded?.failed ?? [];
  const reading = cohort.excluded?.processing ?? [];
  const incomplete = cohort.excluded?.incomplete ?? [];
  const r = cohort.reading ?? null;
  const versions = scope?.key_versions ?? [];
  const latest = versions.find((v) => v.latest);
  // The Overview leaves out Questions to check and Class progress until they have data; say when they appear.
  const later = [
    scope?.mode === "sitting" && !cohort.item_analysis?.length ? "question analysis from 5 graded sheets" : "",
    progressOf(cohort).shown ? "" : "class progress after a comparable re-test",
  ].filter(Boolean).join("; ");

  useEffect(() => {
    if (focusKey > 0) keyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusKey]);

  return (
    <Panel id="about-data" icon={Database} title="About this data" className="scroll-mt-4"
      description={<>
        Sheets not counted · Answer key · Reading quality · Cost · Rules
        {later ? <span className="mt-0.5 block text-xs">{later.charAt(0).toUpperCase() + later.slice(1)}.</span> : null}
      </>}
      action={<button type="button" aria-expanded={open} aria-controls="cohort-data-details" onClick={() => onToggle(!open)} className={cn(link, "min-h-11 sm:min-h-0")}>{open ? "Hide details" : "View details"}</button>}>
      <div id="cohort-data-details" hidden={!open}>
      <div className="space-y-5 border-t border-line-soft px-4 py-4 text-sm text-fg">
        {demo > 0 ? (
          <section className="space-y-1">
            <h3 className={H3}>Sample data</h3>
            <p>
              {demo === total
                ? `Every sheet in this view (${total}) is`
                : `${demo} of the ${total} sheets in this view are`}{" "}
              synthetic demo data, added by the demo seed rather than read from uploaded sheets
              {live > 0 ? `; ${live === 1 ? "1 sheet was" : `${live} sheets were`} uploaded and read for real` : ""}. Uploaded
              sheets are always read and graded for real and never fall back to sample grades.
            </p>
          </section>
        ) : null}

        <section className="space-y-1">
          <h3 className={H3}>Not counted in the class numbers</h3>
          {held.length || failed.length || reading.length || incomplete.length ? (
            <ul className="space-y-0.5">
              {held.length ? <li>Held for your check: {held.join(", ")}</li> : null}
              {failed.length ? <li>Could not be read: {failed.join(", ")}</li> : null}
              {reading.length ? <li>Still being read: {reading.join(", ")}</li> : null}
              {incomplete.length ? <li>Incomplete attempt left out (under half the questions answered; an earlier complete test is used when there is one): {incomplete.join(", ")}</li> : null}
            </ul>
          ) : (
            <p>Every sheet in this view is counted.</p>
          )}
          {scope && scope.sheets > scope.students ? (
            <p className="text-fg">
              {plural(scope.sheets, "graded sheet")} from {plural(scope.students, "student")}: each student counts once, with
              their latest sheet{scope.mode === "all" ? " (their latest test)" : ""}.
              {superseded.length ? (
                <span className="mt-1 block text-fg-muted">
                  An older sheet was replaced for: {superseded.join(", ")}. Two different students with the same name and no
                  roll number would also show here - check before relying on the count.
                </span>
              ) : null}
            </p>
          ) : null}
        </section>

        <section ref={keyRef} className="scroll-mt-4 space-y-2" aria-labelledby="about-key">
          <h3 id="about-key" className={H3}>
            Answer key {scope?.mode === "sitting" ? "for this test" : "used"}
          </h3>
          {versions.length ? (
            <p className="text-fg-muted">
              {latest ? `Key ${latest.version}: ` : ""}
              {versions.map((v) => `${plural(v.sheets, "sheet")} on ${v.version}`).join(", ")}.
            </p>
          ) : null}
          <RubricVersionsPanel
            preferredRubricId={scope?.latest_rubric_id ?? null}
            defaultOpen={focusKey > 0}
            onRerunQueued={onRerunQueued}
            onToast={onToast}
          />
        </section>

        <section className="space-y-1">
          <h3 className={H3}>Reading and cost</h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-fg-muted">Reading confidence</dt>
              <dd className="font-medium tabular-nums">
                {live === 0 ? (
                  <>
                    —<span className="ml-1 text-xs font-normal text-fg-muted">(demo sheets are not read)</span>
                  </>
                ) : r?.mean_confidence != null ? (
                  `${Math.round(r.mean_confidence * 100)}%`
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Average time per sheet</dt>
              <dd className="font-medium tabular-nums">
                {duration(r?.avg_seconds_per_sheet)}
                {r && r.live_sheets === 0 ? <span className="ml-1 text-xs font-normal text-fg-muted">(no uploaded sheets)</span> : null}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Reading cost per uploaded sheet</dt>
              <dd className="font-medium tabular-nums">
                {r?.cost_per_live_sheet_inr != null ? `Rs ${r.cost_per_live_sheet_inr.toFixed(2)}` : "—"}
                {r && r.costed_sheets > 0 ? (
                  <span className="ml-1 text-xs font-normal text-fg-muted">({plural(r.costed_sheets, "sheet")})</span>
                ) : null}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-fg-muted">
            Demo sheets are never costed.{" "}
            <Link href={staff.owner} className={link}>
              Full cost breakdown on Owner
            </Link>
          </p>
        </section>

        <section className="space-y-1.5">
          <h3 className={H3}>Rules</h3>
          <p>
            <span className="font-medium">Urgency:</span> {COHORT_URGENCY_RULE}.
          </p>
          <p>
            <span className="font-medium">Colours on this page:</span> a chapter or subject bar takes its subject&apos;s colour
            (Physics blue, Chemistry teal, Botany or Biology green, Zoology yellow), and its tick marks {RETEACH_LINE}%. Status pills use red,
            amber and green for at risk, needs attention and on track. Answer charts use teal, peach and lilac for right, wrong and blank.
          </p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-fg-muted">
            <span className="font-medium text-fg">Mastery bands on student reports:</span>
            {(["weak", "ok", "good"] as Tone[]).map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5">
                <span className={cn("size-2.5 rounded-[2px]", TONES[t].dot)} aria-hidden />
                {TONES[t].label} {TONES[t].range}
              </span>
            ))}
          </p>
          <p>
            <span className="font-medium">Re-teach:</span> a chapter is offered for a class re-teach with {RETEACH_RULE},
            measured on two or more questions. On a short paper where every chapter has one question, a chapter with three
            or more students below {RETEACH_LINE}% is offered as a hint. Whole-subject rows are never offered.
          </p>
          <p>
            <span className="font-medium">Change since the last test:</span> the class averages are compared only when both
            papers cover the same subjects and at least half the class sat both; otherwise the change of the students who
            sat both is shown. Bonus questions (full marks to everyone) are left out of attempts and question figures.
          </p>
        </section>
      </div>
      </div>
    </Panel>
  );
}
