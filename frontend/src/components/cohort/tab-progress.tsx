"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { TrendingUp, Users, Building2, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BarList, DataTable, Dumbbell, LineChart } from "@/components/charts";
import { EmptyState, ErrorState, link, Notice, Panel, td, th, tr } from "@/components/ui";
import { errorMessage, getInterventionEffectiveness } from "@/lib/api";
import { pct1, plural } from "@/lib/format";
import type { Cohort, InterventionEffectiveness } from "@/lib/types";
import { cn } from "@/lib/utils";
import { dayMonth, fullDate, pts } from "./format";

function BatchTrend({ cohort }: { cohort: Cohort }) {
  const [all, setAll] = useState(false);
  const scope = cohort.scope;
  if (!scope || scope.batch_id === null) {
    return (
      <Panel icon={TrendingUp} title="The batch over time">
        <EmptyState title="Pick a batch to see its class average test by test." />
      </Panel>
    );
  }
  const points = (cohort.sittings ?? [])
    .filter((s) => s.batch_id === scope.batch_id && s.is_class && s.average_pct !== null)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (points.length < 2) {
    return (
      <Panel icon={TrendingUp} title={`${scope.batch_name ?? "This batch"} over time`}>
        <EmptyState
          title={`${scope.batch_name ?? "This batch"} has ${points.length === 1 ? "one class test" : "no class test"} so far.`}
          body="The trend appears after the second class test (3 or more students on one test)."
        />
      </Panel>
    );
  }
  const label = (s: (typeof points)[number]) => `${s.short_name} ${dayMonth(s.date)}`;
  const last = points[points.length - 1];
  const firstPoint = points[0];
  // A change line only between comparable papers (backend sittings.comparable); otherwise the sittings are listed.
  const notComparable = points.slice(1).filter((s) => s.comparable_previous === false).length;
  return (
    <Panel icon={TrendingUp}
      title="Class trend"
      action={points.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>{all ? "Show fewer" : "View all tests"}</button> : null}
      description={
        notComparable
          ? `${plural(points.length, "class paper")} · ${notComparable} not comparable · Averages listed separately`
          : `${firstPoint.short_name} ${pct1(firstPoint.average_pct)} · ${last.short_name} ${pct1(last.average_pct)} · Class average`
      }
    >
      <Notice className="mb-3">
        {notComparable
          ? "Different papers need at least 45 questions, the same subjects and total marks to compare."
          : "Different papers vary in difficulty. Compare class averages with care."}
      </Notice>
      <div className="space-y-4">
        {notComparable ? null : (
          <LineChart
            unit="%"
            yDomain={[0, 100]}
            series={[
              { name: "Class average", series: 1, points: points.map((s) => ({ x: label(s), y: s.average_pct ?? 0 })) },
              { name: "Median", series: "context", points: points.map((s) => ({ x: label(s), y: s.median_pct ?? 0 })) },
            ]}
          />
        )}
        <div className="min-w-0 max-w-full overflow-x-auto">
        <table className="w-full border-collapse">
          <caption className="sr-only">Class tests of this batch</caption>
          <thead>
            <tr>
              <th scope="col" className={th}>
                Date
              </th>
              <th scope="col" className={th}>
                Paper
              </th>
              <th scope="col" className={cn(th, "hidden text-right sm:table-cell")}>
                Students
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Average
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                At risk
              </th>
            </tr>
          </thead>
          <tbody>
            {(all ? [...points].reverse() : [...points].reverse().slice(0, 5)).map((s) => {
              const current = s.test_id === scope.test_id;
              return (
                <tr key={s.test_id} className={tr} data-selected={current || undefined}>
                  <td className={cn(td, "whitespace-nowrap text-fg-muted")}>{dayMonth(s.date)}</td>
                  <th scope="row" className={cn(td, "text-left font-normal")}>
                    {s.test_name}
                    {current ? <span className="ml-1.5 text-xs text-fg-muted">(this test)</span> : null}
                    {s.comparable_previous === false ? (
                      <span className="block text-xs text-fg-muted">not comparable with the test before</span>
                    ) : null}
                  </th>
                  <td className={cn(td, "hidden text-right sm:table-cell")}>{s.students}</td>
                  <td className={cn(td, "text-right")}>{pct1(s.average_pct)}</td>
                  <td className={cn(td, "text-right")}>{s.urgency_counts.at_risk}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    </Panel>
  );
}

/** Each student against the test they sat just before (backend sittings.pairs), in every view. */
function Paired({ cohort }: { cohort: Cohort }) {
  const [all, setAll] = useState(false);
  const paired = cohort.paired_change;
  const scope = cohort.scope;
  if (!paired || !scope) return null;
  const same = paired.rows.filter((r) => r.comparable !== false);
  const other = paired.rows.filter((r) => r.comparable === false);
  const now = scope.short_name ?? "Latest test";
  // One earlier test for everyone (e.g. Mock 09) names the column; otherwise each row says its own.
  const names = [...new Set(same.map((r) => r.prev_test ?? ""))];
  const prevName = names.length === 1 && names[0] ? names[0] : "Previous test";
  const notComparable = other.length ? (
    <details className="text-xs text-fg-muted">
      <summary className={cn(link, "min-h-11 cursor-pointer py-2 sm:min-h-0")}>Not comparable · {plural(other.length, "student")}</summary>
      <Notice className="mb-2">Different subjects, total marks or a paper under 45 questions.</Notice>
      <ul className="divide-y divide-line-soft">
        {other.map((r) => <li key={r.submission_id} className="py-1.5">{r.name} · {r.prev_test || "Previous paper"} {pct1(r.prev)} · Now {pct1(r.now)}</li>)}
      </ul>
    </details>
  ) : null;
  if (!same.length && !other.length) return null;
  if (paired.paired < 3) {
    return (
      <Panel icon={Users} title="Student progress">
        <div className="space-y-2">
          {same.length ? (
            <p className="text-sm text-fg">
              {plural(same.length, "student")} with a comparable earlier test: mean change {pts(paired.mean_change)}. Too few to
              chart; the overview lists them.
            </p>
          ) : null}
          {notComparable}
        </div>
      </Panel>
    );
  }
  return (
    <Panel icon={Users}
      title="Student progress"
      action={same.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>{all ? "Show fewer" : "View all students"}</button> : null}
      description={`${prevName} · ${now} · Mean change ${pts(paired.mean_change)}`}
    >
      <div className="space-y-3">
        <Notice>{paired.improved} up 5 or more · {paired.declined} down 5 or more · {paired.steady} steady{other.length ? ` · ${other.length} not comparable` : ""}</Notice>
        <Dumbbell unit="%" domain={[0, 100]} aLabel={now} bLabel={prevName} rows={(all ? same : same.slice(0, 5)).map((r) => ({ label: r.name, a: r.now, b: r.prev }))} />
        {notComparable}
        <DataTable
          table={{
            columns: ["Student", prevName, now, "Change"],
            rows: (all ? same : same.slice(0, 5)).map((r) => [
              r.name,
              `${pct1(r.prev)}${prevName === "Previous test" && r.prev_test ? ` (${r.prev_test})` : ""}`,
              pct1(r.now),
              pts(r.change),
            ]),
          }}
        />
      </div>
    </Panel>
  );
}

function Batches({ cohort }: { cohort: Cohort }) {
  const [all, setAll] = useState(false);
  const rows = cohort.batch_comparison ?? [];
  if (rows.length < 2) return null;
  const thin = rows.filter((r) => r.thin);
  return (
    <Panel icon={Building2}
      title="Comparable batch view"
      action={rows.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>{all ? "Show fewer" : "View all batches"}</button> : null}
      description={`${cohort.scope?.short_name ?? "Current paper"} · ${plural(rows.length, "batch", "batches")}`}
    >
      <Notice className="mb-3">Compare the same paper/version only. No teacher ranking or causal attribution.</Notice>
      {thin.length ? <Notice tone="warn" className="mb-3">{thin.map((r) => r.batch_name).join(", ")}: fewer than 3 students · Limited comparison evidence.</Notice> : null}
      <BarList
        unit="%"
        items={(all ? rows : rows.slice(0, 5)).map((r) => ({
          label: `${r.batch_name}${r.is_current ? " (this batch)" : ""}, ${plural(r.students, "student")}`,
          value: r.average_pct ?? 0,
          max: 100,
          tone: r.thin ? "context" : "default",
          valueLabel: pct1(r.average_pct),
        }))}
      />
    </Panel>
  );
}

function Effect({ cohort, canLog }: { cohort: Cohort; canLog: boolean }) {
  const staff = useStaffRoutes();
  const batchId = cohort.scope?.batch_id ?? null;
  const [data, setData] = useState<InterventionEffectiveness | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const logged = cohort.interventions_logged ?? 0;

  useEffect(() => {
    let cancelled = false;
    getInterventionEffectiveness({ batch_id: batchId })
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [batchId, logged, attempt]);

  const where = batchId !== null ? cohort.scope?.batch_name ?? "this batch" : "all batches";
  const sign = (v: number | null | undefined) => (v === null || v === undefined ? "—" : pts(v));
  return (
    <Panel icon={ClipboardCheck}
      title="Intervention effect"
      description={
        data && data.records > 0
          ? `${plural(logged, "intervention")} logged · ${data.measured} reassessed · ${data.pending} awaiting evidence`
          : undefined
      }
      action={
        data && data.records > 0 ? (
          <Link href={staff.owner} className={link}>
            Full breakdown on Owner
          </Link>
        ) : null
      }
    >
      {error ? (
        <ErrorState what="Could not load the intervention effect." detail={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : data ? (
        data.records === 0 ? (
          <EmptyState
            title={`No interventions logged for ${where} yet.`}
            body={
              canLog
                ? "Use “Log intervention” on a chapter in Re-teach next; the change shows at the students’ next test."
                : batchId === null
                  ? "Pick a batch: class interventions are logged per batch, on a re-teach chapter."
                  : "When a chapter qualifies for a re-teach, log what you did from Re-teach next; the change shows at the students’ next test."
            }
          />
        ) : (
          <>
          <Notice className="mb-3">Mean mastery change at the next paper · Observational, not causal.</Notice>
          <dl className="grid grid-cols-3 divide-x divide-line-soft">
            {[
              ["Treated chapters", sign(data.mean_change_treated)],
              ["Untreated", sign(data.mean_change_control)],
              ["Uplift", sign(data.uplift)],
            ].map(([labelText, value], i) => (
              <div key={labelText} className={cn("min-w-0", i ? "pl-4" : "pr-4")}>
                <dt className="text-xs text-fg-muted">{labelText}</dt>
                <dd className="text-figure tabular-nums text-heading">{value}</dd>
              </div>
            ))}
          </dl>
          </>
        )
      ) : (
        <p className="text-sm text-fg-muted" aria-busy="true">
          Loading
        </p>
      )}
    </Panel>
  );
}

/** Progress tab: the batch over time, each student against their previous test, batches on this test, effect. */
export function ProgressTab({ cohort }: { cohort: Cohort }) {
  const scope = cohort.scope;
  const notClass = scope?.mode === "sitting" && !scope.is_class;
  return (
    <div className="space-y-4">
      <Notice>Incomplete attempts left out: {cohort.excluded?.incomplete?.length ?? 0}</Notice>
      {cohort.previous?.comparable === false && cohort.previous.note ? (
        <Notice>Not comparable with {cohort.previous.short_name}: {cohort.previous.note}.</Notice>
      ) : null}
      {notClass ? (
        <Notice>
          Not a class sitting ({plural(scope?.students ?? 0, "student")}), so it is not compared with the batch&apos;s other
          tests{scope?.date ? ` (sat ${fullDate(scope.date)})` : ""}.
        </Notice>
      ) : null}
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 min-[701px]:grid-cols-2">
        <BatchTrend cohort={cohort} />
        {!notClass ? <Paired cohort={cohort} /> : null}
        <Batches cohort={cohort} />
        <Effect
          cohort={cohort}
          canLog={scope?.batch_id != null && (cohort.chapters ?? []).some((c) => c.reteach_rank !== null)}
        />
      </div>
    </div>
  );
}
