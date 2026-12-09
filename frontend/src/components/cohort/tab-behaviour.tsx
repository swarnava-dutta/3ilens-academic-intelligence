"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { Activity, MinusCircle, CircleDashed, Clock, Brain } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { BarList } from "@/components/charts";
import { BLOOM_LABELS } from "@/components/shared/bloom-badge";
import { EmptyState, link, nameLink, Notice, Panel, td, th, tr } from "@/components/ui";
import { pct1, plural } from "@/lib/format";
import type { Cohort, StudentRiskRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatNumber, formatPct, lost, nOf, reportHref, subjectFill } from "./format";

/** Rows of a chapter list before "Show all". */
const FIRST = 5;

/** Accuracy as 0-100: the patterns API reports fractions (0-1). */
function accPct(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return value <= 1 ? value * 100 : value;
}

function SubHead({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-semibold text-heading">{children}</h3>;
}

/** Name + value on one line, the detail under it (fits a phone without sideways scroll). */
function People({
  rows,
  empty,
}: {
  rows: { id: number; name: string; value: string; detail?: string }[];
  empty: string;
}) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="text-dense text-fg-muted">{empty}</p>;
  return (
    <>
    <ul className="divide-y divide-line-soft">
      {(all ? rows : rows.slice(0, 5)).map((r) => (
        <li key={r.id} className="py-2">
          <p className="flex items-baseline justify-between gap-3 text-sm">
            <Link href={reportHref(staff, r.id)} className={cn(nameLink, "min-w-0 truncate")}>
              {r.name}
            </Link>
            <span className="shrink-0 font-medium tabular-nums text-heading">{r.value}</span>
          </p>
          {r.detail ? <p className="mt-0.5 text-xs text-fg-muted">{r.detail}</p> : null}
        </li>
      ))}
    </ul>
    {rows.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>{all ? "Show Fewer" : `View All ${rows.length}`}</button> : null}
    </>
  );
}

function riskRows(rows: StudentRiskRow[], value: (r: StudentRiskRow) => string) {
  return rows.map((r) => ({
    id: r.submission_id,
    name: r.student_name,
    value: value(r),
    detail: r.detail,
  }));
}

/**
 * A chapter table (first five rows, then "View all"), drawn to the panel's edges. Headers and the
 * chapter column wrap, so on a phone the table fits the panel instead of pushing the page sideways.
 */
function ChapterTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: { topic: string; subject?: string; whole?: boolean; cells: string[] }[];
}) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, FIRST);
  return (
    <div>
      {/* Full-bleed in the panel; tighter cells on phones, and the table scrolls inside the panel
          (never the page) if a long value still does not fit. */}
      <div className="min-w-0 max-w-full overflow-x-auto">
        <table className="w-full border-collapse">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={cn(th, "px-2 sm:px-3")}>
                Chapter
              </th>
              {columns.map((c) => (
                <th key={c} scope="col" className={cn(th, "px-2 text-right whitespace-normal sm:px-3")}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.topic} className={tr}>
                <th scope="row" className={cn(td, "px-2 text-left font-normal break-words sm:px-3")}>
                  {r.subject ? <span aria-hidden className={cn("mr-1.5 inline-block size-2.5 rounded-full", subjectFill(r.subject))} /> : null}
                  {r.topic}
                  {r.whole ? <span className="ml-1.5 text-xs text-fg-muted">(whole subject)</span> : null}
                </th>
                {r.cells.map((c, i) => (
                  <td key={i} className={cn(td, "px-2 text-right whitespace-nowrap sm:px-3")}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > FIRST ? (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "mt-2 min-h-11 text-dense sm:min-h-0")}>
          {all ? "Show Fewer" : `View All ${rows.length}`}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Exam behaviour (NEET-specific): negative marking, skipping, end-of-paper fatigue and recall vs
 * application, one panel each; the description carries the key fact.
 */
export function BehaviourTab({ cohort }: { cohort: Cohort }) {
  const [allBloom, setAllBloom] = useState(false);
  const attempt = cohort.attempt ?? null;
  const patterns = cohort.patterns;
  const rows = cohort.students_view ?? [];
  const fatigue = patterns?.fatigue ?? null;
  const transfer = patterns?.transfer ?? null;
  const over = patterns?.negative_marking?.students ?? [];

  if (!attempt && !fatigue && !transfer) {
    return (
      <Panel icon={Activity} title="Exam Behaviour">
        <EmptyState
          title="Nothing to show on exam behaviour here."
          body="This view has no multiple-choice questions and no recall-against-application pairs."
        />
      </Panel>
    );
  }

  const n = cohort.scope?.students ?? 0;
  const lostMost = [...rows]
    .filter((r) => r.negative_marks > 0)
    .sort((a, b) => b.negative_marks - a.negative_marks || a.student_name.localeCompare(b.student_name));
  const skippers = rows
    .filter((r) => r.mcq_count > 0 && r.blanks / r.mcq_count >= 0.25)
    .sort((a, b) => b.blanks / b.mcq_count - a.blanks / a.mcq_count);
  const bloom = (patterns?.bloom_profile ?? []).filter((b) => b.questions > 0 && accPct(b.accuracy) !== null);
  // +4 / -1: the marks lost equal the wrong answers, so one figure says both.
  const oneForOne = attempt ? attempt.negative_marks_total === attempt.wrong : false;
  const blankRate = attempt
    ? (attempt.blank_rate ?? Math.round((attempt.blanks / attempt.mcq_answers) * 1000) / 10)
    : null;
  const perStudent = attempt ? attempt.same_length !== false && attempt.students === n : false;

  return (
    <div className="space-y-4">
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 min-[701px]:grid-cols-2">
        {attempt ? (
          <Panel icon={MinusCircle}
            title="Negative Marking"
            description={`${formatNumber(attempt.negative_marks_total)} marks lost · ${plural(attempt.wrong, "wrong answer")}${
              n > 1 ? ` · ${formatNumber(attempt.negative_per_student)} per student` : ""
            } · ${pct1(attempt.accuracy_attempted)} right when attempted`}
          >
            <div className="space-y-4">
              {attempt.students < n ? <p className="text-xs text-fg-muted">Evidence from {plural(attempt.students, "student")} with MCQ papers.</p> : null}
              <Notice>
                NEET marks +4 and −1: attempting pays off when a student is at least 20% sure of the answer (with 4
                options, a pure guess still gains 0.25 marks on average).
              </Notice>
              <ChapterTable
                caption="Wrong answers by chapter"
                columns={
                  oneForOne ? ["Wrong, marks lost", "Right when answered"] : ["Wrong", "Lost", "Right when answered"]
                }
                rows={[...attempt.by_topic]
                  .filter((t) => t.wrong > 0)
                  .sort((a, b) => b.negative_marks - a.negative_marks || a.topic.localeCompare(b.topic))
                  .map((t) => ({
                    topic: t.topic,
                    subject: t.subject,
                    whole: t.subject_level,
                    cells: oneForOne
                      ? [`${t.wrong} (${lost(t.negative_marks)})`, pct1(t.accuracy_attempted)]
                      : [String(t.wrong), lost(t.negative_marks), pct1(t.accuracy_attempted)],
                  }))}
              />
              {n > 1 ? (
                <div className="space-y-1">
                  <SubHead>Lost most</SubHead>
                  <People
                    rows={lostMost.map((r) => ({
                      id: r.submission_id,
                      name: r.student_name,
                      value: lost(r.negative_marks),
                      detail: `${plural(r.wrong, "wrong answer")} of ${r.attempted} attempted, ${pct1(r.accuracy_attempted)} right when attempted`,
                    }))}
                    empty="No student lost marks to wrong answers."
                  />
                </div>
              ) : null}
              {over.length ? (
                <div className="space-y-1">
                  <SubHead>Guessing below the 20% line</SubHead>
                  <p className="text-xs text-fg-muted">Wrong answers outweigh the right ones in a chapter.</p>
                  <People rows={riskRows(over, (r) => lost(r.value))} empty="" />
                </div>
              ) : null}
            </div>
          </Panel>
        ) : null}

        {attempt ? (
          <Panel icon={CircleDashed}
            title="Skipping"
            description={
              perStudent
                ? `${formatNumber(attempt.blanks_per_student)} blanks per student · ${pct1(blankRate)} of answers`
                : `${pct1(blankRate)} of answers left blank`
            }
          >
            <div className="space-y-4">
              <ChapterTable
                caption="Blank answers by chapter"
                columns={["Blank", "Rate"]}
                rows={[...attempt.by_topic]
                  .filter((t) => t.blanks > 0)
                  .sort((a, b) => b.blank_rate - a.blank_rate || a.topic.localeCompare(b.topic))
                  .map((t) => ({
                    topic: t.topic,
                    subject: t.subject,
                    whole: t.subject_level,
                    cells: [`${t.blanks} of ${t.answers}`, pct1(t.blank_rate)],
                  }))}
              />
              <div className="space-y-1">
                <SubHead>Skipped a quarter of the paper or more</SubHead>
                <People
                  rows={skippers.map((r) => ({
                    id: r.submission_id,
                    name: r.student_name,
                    value: `${r.blanks} of ${r.mcq_count}`,
                    detail: `${pct1(Math.round((r.blanks / r.mcq_count) * 1000) / 10)} left blank, ${pct1(r.accuracy_attempted)} right when attempted`,
                  }))}
                  empty="No student left a quarter of the paper blank."
                />
              </div>
            </div>
          </Panel>
        ) : null}

        {fatigue ? (
          <Panel icon={Clock}
            title="Paper Fatigue"
            description={`${nOf(fatigue.flagged_count, fatigue.students_profiled)} flagged · Graded paper evidence`}
          >
            <div className="space-y-3">
              <p className="text-dense text-fg">Class accuracy · First two thirds {formatPct(accPct(fatigue.early_accuracy))} · Final third {formatPct(accPct(fatigue.late_accuracy))}</p>
              <Notice>{plural(fatigue.students_profiled, "student")} assessed · Papers with 6 or more questions.</Notice>
              <People
                rows={riskRows(fatigue.students, (r) => `${formatNumber(r.value)} pts`)}
                empty="No student is flagged for fatigue."
              />
            </div>
          </Panel>
        ) : null}

        {transfer ? (
          <Panel icon={Brain} title="Recall & Application" description="Accuracy by question level"
            action={bloom.length > FIRST ? <button type="button" aria-expanded={allBloom} onClick={() => setAllBloom((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>{allBloom ? "Show Fewer" : "View All Levels"}</button> : null}>
            <div className="space-y-4">
              {bloom.length ? (
                <BarList
                  unit="%"
                  items={(allBloom ? bloom : bloom.slice(0, FIRST)).map((b) => ({
                    label: `${b.level} ${BLOOM_LABELS[b.level]}`,
                    value: accPct(b.accuracy) ?? 0,
                    max: 100,
                    valueLabel: `${formatPct(accPct(b.accuracy))}, ${plural(b.questions, "answer")}`,
                  }))}
                />
              ) : null}
              <p className="text-xs text-fg-muted">
                Memorising: recall questions ({BLOOM_LABELS.K1} or {BLOOM_LABELS.K2}) right but application questions
                (K3 and up) on the same concept wrong.
              </p>
              <div className="space-y-1">
                <SubHead>Memorising in 2 or more concepts</SubHead>
                <People
                  rows={transfer.students.map((r) => ({
                    id: r.submission_id,
                    name: r.student_name,
                    value: plural(Math.round(r.value), "concept"),
                    detail: r.detail,
                  }))}
                  empty="No student is memorising in two or more concepts."
                />
              </div>
            </div>
          </Panel>
        ) : null}
      </div>
      <Notice tone="warn">
        The thresholds on this tab are defaults; confirm them with the academic lead.
      </Notice>
    </div>
  );
}
