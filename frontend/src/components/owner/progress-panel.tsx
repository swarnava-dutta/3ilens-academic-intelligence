"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, ChartNoAxesCombined, Users } from "lucide-react";
import { ChartFrame, Dumbbell } from "@/components/charts";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Tag } from "@/components/ui/tag";
import { pct1 } from "@/lib/format";
import type { OwnerDashboard, OwnerProgressStudent } from "@/lib/types";
import { nameLink } from "@/components/ui/styles";
import { ChangeText, Disclosure, signed1 } from "./owner-ui";
import { TrendChart } from "./trend-chart";

function MoverList({ title, rows, empty }: { title: string; rows: OwnerProgressStudent[]; empty: string }) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  const id = "owner-movers-" + title.toLowerCase().replace(/\s+/g, "-");
  const shown = all ? rows : rows.slice(0, 5);
  return (
    <Panel title={title} icon={title.includes("Gains") ? ArrowUpRight : ArrowDownRight}>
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
 * Progress tab: same students, previous vs latest whole-class test (a dumbbell per batch), the
 * biggest gains and drops, and every sitting behind "All sittings".
 */
export function ProgressPanel({ data }: { data: OwnerDashboard }) {
  const [sittingsOpen, setSittingsOpen] = useState(true);
  const progress = data.progress ?? null;
  const batches = data.batches ?? [];
  const withPairs = batches.flatMap((b) => (b.progress && b.progress.students > 0 ? [{ b, p: b.progress }] : []));
  const without = batches.filter((b) => (b.students_graded ?? 0) > 0 && (b.progress?.students ?? 0) === 0);
  const movers = data.progress_students ?? [];
  const gains = movers.filter((m) => m.change > 0).sort((a, b) => b.change - a.change);
  const drops = movers.filter((m) => m.change <= -5).sort((a, b) => a.change - b.change);

  if (!progress) {
    return (
      <Panel title="Performance Trend" icon={ChartNoAxesCombined}>
        <Notice>Same-student progress is not available yet; every sitting is below.</Notice>
        <TrendChart trend={data.trend ?? []} />
      </Panel>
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
  const notComparable = other ? ` ${other} more re-tested on a paper that is not comparable with their previous one, so not counted.` : "";
  const takeaway =
    progress.students > 0
      ? `Re-tested students: ${signed1(progress.mean_change)} pts (${progress.students} students; ${progress.improved} up 5+, ${progress.declined} down 5+, ${progress.steady} steady), each against the test they sat before on a comparable paper.${notComparable}`
      : other
        ? `${other} students re-tested, but on papers that are not comparable with their previous ones (a different test, not full papers over the same subjects), so there is no change to show.`
        : "No student has sat two whole-class tests yet, so there is no like-for-like change to show.";

  return (
    <div className="space-y-3">
      <Panel title="Performance Trend" icon={ChartNoAxesCombined} action={
        <Disclosure open={sittingsOpen} onToggle={() => setSittingsOpen((v) => !v)} controls="owner-all-sittings">
          {sittingsOpen ? "Hide All Sittings" : `All Sittings (${(data.trend ?? []).length})`}
        </Disclosure>
      }>
        <div id="owner-all-sittings" hidden={!sittingsOpen}>
          {sittingsOpen ? <TrendChart trend={data.trend ?? []} /> : null}
        </div>
      </Panel>
      <Panel title="Batch Progress" icon={Users}>
      <dl className="mb-3 grid grid-cols-2 gap-3 rounded-control border border-border bg-kpi p-3">
        <div className="min-w-0"><dt className="text-xs text-fg-muted">Comparable re-tested students</dt><dd className="text-figure font-extrabold text-heading">{progress.students}</dd></div>
        <div className="min-w-0"><dt className="text-xs text-fg-muted">Mean change</dt><dd className="text-figure font-extrabold text-heading">{signed1(progress.mean_change)} <span className="text-sm font-normal text-fg-muted">pts</span></dd></div>
      </dl>
      {progress.students > 0 ? <div className="mb-3 flex flex-wrap gap-2"><Tag tone="ok">{progress.improved} up 5+</Tag><Tag tone="bad">{progress.declined} down 5+</Tag><Tag tone="neutral">{progress.steady} steady</Tag></div> : null}
      {rows.length ? (
        <ChartFrame
          title="Previous vs Latest Test"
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
      ) : (
        <Notice>{takeaway}</Notice>
      )}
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
        <div className="grid grid-cols-1 gap-3 min-[701px]:grid-cols-2">
          <MoverList title="Biggest Gains" rows={gains} empty="No student gained on their latest test." />
          <MoverList title="Biggest Drops" rows={drops} empty="No student dropped 5+ points." />
        </div>
      ) : null}

    </div>
  );
}
