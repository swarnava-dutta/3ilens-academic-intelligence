"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { Users, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { UrgencyBadge } from "@/components/shared/urgency-badge";
import { plural } from "@/lib/format";
import type { AtRiskRow, RankingRow } from "@/lib/types";
import { link, nameLink, Notice, Panel } from "@/components/ui";
import { cn } from "@/lib/utils";
import { TD, TH } from "./card";
import { formatNumber, formatPct, reportHref } from "./format";

const EDGE = 5;
const TOGGLE = cn(link, "min-h-11 sm:min-h-0");
const LINK = nameLink;

function RankRow({ row }: { row: RankingRow }) {
  const staff = useStaffRoutes();
  return (
    <tr>
      <td className={cn(TD, "w-10 text-right text-fg-muted")}>{row.rank}</td>
      <th scope="row" className={cn(TD, "max-w-48 truncate text-left font-normal")}>
        <Link href={reportHref(staff, row.submission_id)} className={LINK}>
          {row.student_name}
        </Link>
      </th>
      <td className={cn(TD, "text-right whitespace-nowrap text-fg-muted")}>
        {formatNumber(row.score)} / {formatNumber(row.total_marks)}
      </td>
      <td className={cn(TD, "text-right font-medium text-heading")}>{formatPct(row.pct)}</td>
      <td className={TD}>
        <UrgencyBadge urgency={row.urgency} size="sm" />
      </td>
    </tr>
  );
}

/** Batch ranking by percentage: top and bottom five, with a toggle for the full list. */
export function RankingCard({ ranking, mixed }: { ranking: RankingRow[]; mixed: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const rows = ranking ?? [];
  const [edgeOnly, setEdgeOnly] = useState(false);
  const split = rows.length > EDGE * 2 && edgeOnly && !showAll;
  const top = showAll ? rows : rows.slice(0, EDGE);
  const bottom = split ? rows.slice(-EDGE) : [];

  return (
    <Panel icon={Users} titleId="cohort-ranking-title" title="Class Ranking"
      description={mixed ? "Observed percentage · Different papers" : `${plural(rows.length, "completed student")} · Observed score`}
      action={rows.length > EDGE ? <div className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={showAll} onClick={() => { setEdgeOnly(false); setShowAll((v) => !v); }} className={TOGGLE}>{showAll ? "Show Top 5" : "View All"}</button>
        {rows.length > EDGE * 2 ? <button type="button" aria-pressed={edgeOnly} onClick={() => { setShowAll(false); setEdgeOnly((v) => !v); }} className={TOGGLE}>{edgeOnly ? "Show Top 5" : "Top & Bottom"}</button> : null}
      </div> : null}>

      {mixed ? <Notice className="mb-3">Different papers vary in difficulty · Percentages describe graded evidence in this scope.</Notice> : null}
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">No completed students in this view.</p>
      ) : (
        <div className="relative min-w-0 max-w-full overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse">
            <caption className="sr-only">Batch ranking</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(TH, "text-right")}>
                  Rank
                </th>
                <th scope="col" className={TH}>
                  Student
                </th>
                <th scope="col" className={cn(TH, "text-right")}>
                  Marks
                </th>
                <th scope="col" className={cn(TH, "text-right")}>
                  Observed score
                </th>
                <th scope="col" className={TH}>
                  Urgency
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {top.map((row) => (
                <RankRow key={row.submission_id} row={row} />
              ))}
              {split ? (
                <tr>
                  <td colSpan={5} className="bg-canvas px-3 py-1 text-center text-xs tabular-nums text-fg-muted">
                    {rows.length - EDGE * 2} more
                  </td>
                </tr>
              ) : null}
              {bottom.map((row) => (
                <RankRow key={row.submission_id} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/** Students the urgency rule marks "at risk", with the reasons and their biggest gap. */
export function AtRiskCard({ rows }: { rows: AtRiskRow[] }) {
  const staff = useStaffRoutes();
  const [showAll, setShowAll] = useState(false);
  const list = rows ?? [];
  const shown = showAll ? list : list.slice(0, EDGE);
  return (
    <Panel icon={TriangleAlert} titleId="cohort-atrisk-title" title="At-risk Students"
      description={list.length ? `${plural(list.length, "student")} · Below 55% or several weak topics` : "Nobody is at risk in this view"}
      action={list.length > EDGE ? <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className={TOGGLE}>{showAll ? "Show Top 5" : "View All"}</button> : null}>

      {list.length === 0 ? (
        <p className="text-sm text-fg-muted">No student meets the at-risk rule here.</p>
      ) : (
        <div className="relative min-w-0 max-w-full overflow-x-auto">
          <table className="w-full min-w-[480px] border-collapse">
            <caption className="sr-only">At-risk students</caption>
            <thead>
              <tr>
                <th scope="col" className={TH}>
                  Student
                </th>
                <th scope="col" className={cn(TH, "text-right")}>
                  Observed score
                </th>
                <th scope="col" className={TH}>
                  Biggest gap
                </th>
                <th scope="col" className={TH}>
                  Reasons
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {shown.map((row) => (
                <tr key={row.submission_id}>
                  <th scope="row" className={cn(TD, "text-left font-normal whitespace-nowrap")}>
                    <Link href={reportHref(staff, row.submission_id)} className={LINK}>
                      {row.student_name}
                    </Link>
                  </th>
                  <td className={cn(TD, "text-right font-medium text-bad-600")}>{formatPct(row.pct)}</td>
                  <td className={TD}>{row.top_gap || "—"}</td>
                  <td className={cn(TD, "min-w-56 text-xs text-fg-muted")}>
                    {(row.reasons ?? []).length ? (
                      <ul className="space-y-0.5" title={row.reasons.join("; ")}>
                        {row.reasons.map((reason, i) => (
                          <li key={i} className="line-clamp-2">
                            {reason}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
