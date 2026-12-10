"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Users } from "lucide-react";
import { ChartFrame, Dumbbell } from "@/components/charts";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Tag } from "@/components/ui/tag";
import { pct1 } from "@/lib/format";
import type { OwnerDashboard, OwnerProgressStudent } from "@/lib/types";
import { link, nameLink, tapTarget } from "@/components/ui/styles";
import { ChangeText, Disclosure, signed1 } from "./owner-ui";
import { TrendChart } from "./trend-chart";

function MoverList({ title, rows, empty }: { title: string; rows: OwnerProgressStudent[]; empty: string }) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  const id = "owner-movers-" + title.toLowerCase().replace(/\s+/g, "-");
  const shown = all ? rows : rows.slice(0, 5);
  return (
    <Panel title={title} icon={title.includes("gains") ? ArrowUpRight : ArrowDownRight}>
      {rows.length === 0 ? (
        <p className="mt-2 text-dense text-fg-muted">{empty}</p>
      ) : (
        <ol id={id} className="mt-1 divide-y divide-line-soft">
          {shown.map((m, i) => (
            <li
              key={m.submission_id}
              title={`${m.before_test}, then ${m.after_test} (different papers)`}
              className="flex flex-col gap-y-0.5 py-1.5 text-dense sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-3"
            >
              <span className="min-w-0">
                <span aria-hidden className="mr-2 inline-flex size-6 items-center justify-center rounded-full bg-plan-rank text-xs font-bold text-plan-rank-foreground">{i + 1}</span>
                <Link href={staff.report(m.submission_id)} className={nameLink + " inline-flex min-h-11 items-center sm:min-h-0"}>
                  {m.student_name}
                </Link>{" "}
                <span className="text-xs text-fg-muted">{m.batch_name}</span>
              </span>
              <span className="shrink-0 tabular-nums text-fg">
                {pct1(m.before_pct)} to {pct1(m.after_pct)} <ChangeText value={m.change} suffix="" className="ml-1 font-medium" />
                <span className="sr-only">
                  {" "}
                  ({m.before_test} to {m.after_test})
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {rows.length > 5 ? <Disclosure open={all} onToggle={() => setAll((v) => !v)} controls={id}>{all ? "Show fewer" : `View all ${rows.length} students`}</Disclosure> : null}
    </Panel>
  );
}

/**
 * Dashboard progress: the trend, one compact batch-progress panel (same students, previous vs latest
 * whole-class test) and the biggest gains (and drops, when any). One link row under the heading opens
 * the progress, chapter and exam behaviour detail in Cohort intelligence.
 */
export function ProgressPanel({ data }: { data: OwnerDashboard }) {
  const staff = useStaffRoutes();
  const cohortHref = (tab: string) => {
    const params = new URLSearchParams({ tab });
    if (data.scope_branch_id != null) params.set("branch_id", String(data.scope_branch_id));
    return `${staff.cohort()}?${params}`;
  };
  const heading = (
    <div>
      <h2 id="progress-title" tabIndex={-1} className="text-lg font-bold text-heading">Progress</h2>
      <nav aria-label="Open in Cohort intelligence" className="flex flex-wrap items-center gap-x-2 text-dense text-fg-muted">
        Open in Cohort intelligence:
        {[["progress", "Progress"], ["chapters", "Chapters"], ["behaviour", "Exam behaviour"]].map(([tab, label], i) => (
          <span key={tab} className="inline-flex items-center gap-x-2">{i ? <span aria-hidden>·</span> : null}<Link href={cohortHref(tab)} className={`${link} ${tapTarget}`}>{label}</Link></span>
        ))}
      </nav>
    </div>
  );
  const progress = data.progress ?? null;
  const batches = data.batches ?? [];
  const withPairs = batches.flatMap((b) => (b.progress && b.progress.students > 0 ? [{ b, p: b.progress }] : []));
  const without = batches.filter((b) => (b.students_graded ?? 0) > 0 && (b.progress?.students ?? 0) === 0);
  const movers = data.progress_students ?? [];
  const gains = movers.filter((m) => m.change > 0).sort((a, b) => b.change - a.change);
  const drops = movers.filter((m) => m.change <= -5).sort((a, b) => a.change - b.change);
  // All branches: one trend line per branch (a branch's batches averaged per date); one branch: a line per batch.
  const branchOf = data.scope_branch_id == null && (data.branches ?? []).length > 1
    ? new Map(batches.map((b) => [b.batch.id, { id: b.batch.branch_id ?? 0, name: b.batch.branch_name ?? "No branch" }]))
    : undefined;

  if (!progress) {
    return (
      <section id="owner-details" aria-labelledby="progress-title" className="scroll-mt-20 space-y-3">
        {heading}
        <TrendChart trend={data.trend ?? []} groups={branchOf} />
      </section>
    );
  }

  const rows = withPairs.map(({ b, p }) => ({
    label: `${b.batch.name}, ${p.students} of ${b.students_graded ?? b.students}`,
    a: p.mean_after ?? 0,
    b: p.mean_before ?? 0,
  }));
  // A dot plot needs no zero baseline: fit the axis to the values (10-point steps) so a 6-point change is visible.
  const values = rows.flatMap((r) => [r.a, r.b]);
  const lo = values.length ? Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10) : 0;
  const hi = values.length ? Math.min(100, Math.ceil((Math.max(...values) + 5) / 10) * 10) : 100;
  const domain: [number, number] = hi - lo >= 20 ? [lo, hi] : [Math.max(0, lo - 10), Math.min(100, hi + 10)];
  const other = progress.not_comparable ?? 0;
  const takeaway =
    progress.students > 0
      ? other ? `${other} more re-tested on a paper that is not comparable with their previous one, so not counted.` : undefined
      : other
        ? `${other} students re-tested, but on papers that are not comparable with their previous ones (a different test, not full papers over the same subjects), so there is no change to show.`
        : "No student has sat two whole-class tests yet, so there is no like-for-like change to show.";

  return (
    <section id="owner-details" aria-labelledby="progress-title" className="scroll-mt-20 space-y-3">
      {heading}
      <TrendChart trend={data.trend ?? []} groups={branchOf} />
      <Panel title="Batch progress" icon={Users} description="Each re-tested student against the test they sat before on a comparable paper.">
      {progress.students > 0 ? (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-heading tabular-nums">{progress.students} re-tested · {signed1(progress.mean_change)} pts</span>
          <Tag tone="ok">{progress.improved} up 5+</Tag><Tag tone={progress.declined ? "bad" : "neutral"}>{progress.declined} down 5+</Tag><Tag tone="neutral">{progress.steady} steady</Tag>
        </p>
      ) : null}
      {rows.length ? (
        <ChartFrame
          title="Previous vs latest test"
          takeaway={takeaway}
          table={{
            columns: ["Batch", "Students", "Previous", "Latest", "Change", "Up 5+", "Down 5+", "Steady"],
            rows: withPairs.map(({ b, p }) => [
              b.batch.name,
              p.students,
              pct1(p.mean_before),
              pct1(p.mean_after),
              signed1(p.mean_change),
              p.improved,
              p.declined,
              p.steady,
            ]),
          }}
        >
          <Dumbbell rows={rows} aLabel="Latest test" bLabel="Previous test" domain={domain} unit="%" />
        </ChartFrame>
      ) : takeaway ? (
        <Notice>{takeaway}</Notice>
      ) : null}
      {without.length ? (
        <Notice>
          {without
            .map((b) =>
              b.progress?.not_comparable
                ? `${b.batch.name}: ${b.progress.not_comparable} re-tested, not comparable`
                : `${b.batch.name}: no repeat whole-class test yet`,
            )
            .join("; ")}
        </Notice>
      ) : null}
      </Panel>

      {movers.length ? (
        <>
          <MoverList title="Biggest gains" rows={gains} empty="No student gained on their latest test." />
          {drops.length ? <MoverList title="Biggest drops" rows={drops} empty="" /> : null}
        </>
      ) : null}
    </section>
  );
}
