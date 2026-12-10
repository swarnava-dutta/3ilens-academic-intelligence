"use client";

import { useCallback, useState, type ReactNode } from "react";
import { CircleCheck, Clock3, HandHeart } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { Tag } from "@/components/ui/tag";
import { IllustrativePill } from "@/components/shared/illustrative-pill";
import { getInterventionEffectiveness } from "@/lib/api";
import type { EffectRow, InterventionEffectiveness } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { fmt, signed } from "./format";
import { Figure, stripCls } from "./kpis";
import { Disclosure, signed1 } from "./owner-ui";
import { CardSkeleton, EmptyNote, ErrorNote, Panel, SamplePill } from "./states";

const MIN_CALIBRATION_N = 5;
/** Owner view: rows measured on fewer actions than this are drawn quietly and tagged. */
const MIN_ROW_N = 5;
const PLAIN_CAVEAT = "Observational: students were not randomised, so the uplift is indicative, not causal.";

/**
 * Uplift as shown: treated minus untreated from the two 1-dp parts, so the row always equals its own
 * tooltip ("+6.7 vs +2.0" is +4.7, never +4.6 from the unrounded means). Falls back to the API value.
 */
function shownUplift(treated: number | null | undefined, control: number | null | undefined, api: number | null): number | null {
  if (typeof treated === "number" && typeof control === "number") return Math.round((treated - control) * 10) / 10;
  return api;
}

/** Diverging bar of the uplift around zero (text carries the sign; colour is secondary). */
function UpliftBar({ row, scale, owner = false }: { row: EffectRow; scale: number; owner?: boolean }) {
  const uplift = owner ? shownUplift(row.mean_change, row.control_change, row.uplift) : row.uplift;
  const u = uplift ?? 0;
  const sgn = owner ? signed1 : signed;
  const width = Math.min(50, (Math.abs(u) / scale) * 50);
  const small = owner && row.n < MIN_ROW_N;
  const improved =
    owner && row.improved_share !== null && row.improved_share !== undefined
      ? `${Math.round(row.improved_share * row.n)} of ${row.n} improved`
      : null;
  return (
    <li
      className={cn(
        "grid items-center gap-2 text-sm",
        // Owner view below sm: label and value on one line, then a full-width bar.
        owner
          ? "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,12rem)_1fr_auto]"
          : "grid-cols-[minmax(0,9rem)_1fr_auto] sm:grid-cols-[minmax(0,12rem)_1fr_auto]",
      )}
    >
      <span className="min-w-0 text-fg" title={row.label}>
        <span className="block truncate">
          {row.label} <span className="text-xs tabular-nums text-fg-muted">n={row.n}</span>
        </span>
        {small ? (
          <Tag tone="neutral" className="font-normal">Small sample</Tag>
        ) : improved ? (
          <span className="block text-xs text-fg-muted">{improved}</span>
        ) : null}
      </span>
      <span className={cn("relative h-2.5 bg-border-soft", owner && "order-last col-span-2 sm:order-none sm:col-span-1")} aria-hidden>
        <span className="absolute inset-y-[-3px] left-1/2 w-px bg-border-strong" />
        {uplift !== null ? (
          <span
            className={cn(
              "absolute inset-y-0",
              u >= 0 ? "left-1/2 rounded-r-tag" : "right-1/2 rounded-l-tag",
              // Better is series-1, worse is series-2; a small sample is drawn in the context colour.
              small ? "bg-series-context" : u >= 0 ? "bg-series-1" : "bg-series-2",
            )}
            style={{ width: `${width}%` }}
          />
        ) : null}
      </span>
      <span
        className={cn("w-28 text-right text-xs tabular-nums", small ? "text-fg-muted" : "text-fg")}
        title={`Treated ${sgn(row.mean_change)} pts vs untreated ${sgn(row.control_change)} pts`}
      >
        {uplift === null ? "not measured" : `${sgn(uplift)} pts uplift`}
      </span>
    </li>
  );
}

function EffectivenessBody({
  data,
  compact,
  owner,
  hideCalibration,
  atRiskFollowThrough,
}: {
  data: InterventionEffectiveness;
  compact: boolean;
  owner: boolean;
  hideCalibration: boolean;
  atRiskFollowThrough: { actioned: number; total: number } | null;
}) {
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [kindsOpen, setKindsOpen] = useState(false);
  if (data.records === 0) {
    return (
      <EmptyNote>
        No interventions logged yet. Faculty log an action from a student&apos;s report; the next test measures the change.
      </EmptyNote>
    );
  }
  const kinds = (data.by_kind ?? []).filter((r) => r.n > 0);
  const topics = compact ? [] : (data.by_topic ?? []).filter((r) => r.n > 0);
  const scaleRows = owner ? [...kinds, ...topics].filter((r) => r.n >= MIN_ROW_N) : [...kinds, ...topics];
  const scale = Math.max(
    5,
    ...scaleRows.map((r) => Math.abs((owner ? shownUplift(r.mean_change, r.control_change, r.uplift) : r.uplift) ?? 0)),
  );
  const topUplift = owner ? shownUplift(data.mean_change_treated, data.mean_change_control, data.uplift) : data.uplift;
  const followThrough = owner && atRiskFollowThrough && atRiskFollowThrough.total > 0 ? atRiskFollowThrough : null;
  const caveatTip = data.caveat.replace(/\s*\(V5:[^)]*\)/g, "");
  // The owner view always shows 1 dp ("+2.0 pts"); the cohort card keeps its compact format.
  const sgn = owner ? signed1 : signed;

  return (
    <div className="space-y-4">
      <div
        className={cn(
          stripCls,
          "grid-cols-2 sm:grid-cols-3",
          followThrough && "grid-cols-2 sm:grid-cols-4",
          compact && "xl:grid-cols-1",
        )}
      >
        <Figure
          label="Treated topics"
          value={data.mean_change_treated === null ? "—" : `${sgn(data.mean_change_treated)} pts`}
          hint="mean mastery change at the next test"
        />
        <Figure
          label="Untreated topics"
          value={data.mean_change_control === null ? "—" : `${sgn(data.mean_change_control)} pts`}
          hint="same students, topics with no intervention"
        />
        <Figure
          label="Uplift"
          value={topUplift === null ? "—" : `${sgn(topUplift)} pts`}
          hint="treated minus untreated (mastery points)"
        />
        {followThrough ? (
          <Figure
            label="At-risk students actioned"
            tone={followThrough.actioned < followThrough.total ? "rose" : "default"}
            value={
              <>
                {followThrough.actioned}
                <span className="text-sm font-normal text-fg-muted"> of {followThrough.total}</span>
              </>
            }
            hint="with an action since their latest test"
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2 tabular-nums">
        <Tag tone="neutral">{data.records} logged</Tag>
        <Tag tone="ok" icon={CircleCheck}>{data.measured} measured</Tag>
        <Tag tone={data.pending ? "warn" : "neutral"} icon={Clock3}>{data.pending} awaiting reassessment</Tag>
      </div>

      {kinds.length ? (
        <div>
          <h3 className="text-sm font-semibold text-heading">By kind of action</h3>
          <ul id="effect-by-kind" className="mt-2 space-y-2">
            {(kindsOpen ? kinds : kinds.slice(0, 5)).map((r) => (
              <UpliftBar key={r.key} row={r} scale={scale} owner={owner} />
            ))}
          </ul>
          {kinds.length > 5 ? <Disclosure open={kindsOpen} onToggle={() => setKindsOpen((v) => !v)} controls="effect-by-kind">{kindsOpen ? "Show fewer" : `View all ${kinds.length} action kinds`}</Disclosure> : null}
        </div>
      ) : null}

      {topics.length ? (
        <div>
          <h3 className="text-sm font-semibold text-heading">By topic</h3>
          <ul id="effect-by-topic" className="mt-2 space-y-2">
            {(topicsOpen ? topics : topics.slice(0, 5)).map((r) => (
              <UpliftBar key={r.key} row={r} scale={scale} owner={owner} />
            ))}
          </ul>
          {topics.length > 5 ? <Disclosure open={topicsOpen} onToggle={() => setTopicsOpen((v) => !v)} controls="effect-by-topic">{topicsOpen ? "Show fewer" : `View all ${topics.length} topics`}</Disclosure> : null}
        </div>
      ) : null}

      {!compact && !hideCalibration && data.by_institution?.length ? (
        <div>
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-heading">
            Calibration factor per institution
            <IllustrativePill
              title="Ratio of measured to predicted mastery gain; used by the what-if simulator when you tick 'Use calibration'. Not a validated forecast."
            />
          </h3>
          <ul className="mt-2 divide-y divide-line-soft border-y border-border-soft">
            {data.by_institution.map((inst) => {
              const ready = inst.calibration_factor !== null && inst.calibration_n >= MIN_CALIBRATION_N;
              return (
                <li key={inst.institution_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-fg">{inst.institution_name}</span>
                  <span className="text-fg tabular-nums">
                    {ready ? (
                      <>
                        <span className="font-medium text-heading">×{fmt(inst.calibration_factor, 2)}</span> (from{" "}
                        {inst.calibration_n} of {inst.measured} measured actions that had a prediction)
                      </>
                    ) : (
                      <span className="text-fg-muted">
                        needs &ge; {MIN_CALIBRATION_N} measured interventions (n = {inst.calibration_n})
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {owner ? (
        <Notice><span title={caveatTip}>
          {PLAIN_CAVEAT}
          {data.is_demo ? " Sample data." : ""}
        </span></Notice>
      ) : (
        <Notice>
          <span className="font-medium text-fg">Caveat: </span>
          {data.caveat}
        </Notice>
      )}
    </div>
  );
}

/**
 * Intervention effectiveness (FR-4.13): treated vs untreated mastery change, by kind / topic,
 * calibration per institution. `compact` drops the per-topic and per-institution detail.
 * `variant="owner"` adds the at-risk follow-through figure, tags rows measured on fewer than 5
 * actions, puts the topics behind a disclosure and shows a one-sentence caveat.
 */
export function EffectivenessCard({
  institutionId = null,
  batchId = null,
  compact = false,
  className,
  variant = "default",
  hideCalibration = false,
  atRiskFollowThrough = null,
  filter,
}: {
  institutionId?: number | null;
  batchId?: number | null;
  compact?: boolean;
  className?: string;
  variant?: "default" | "owner";
  /** Hide the per-institution calibration list (the owner page shows it in the what-if tab). */
  hideCalibration?: boolean;
  /** At-risk students with an action since their latest test (owner payload). */
  atRiskFollowThrough?: { actioned: number; total: number } | null;
  /** A compact control in the header, e.g. the owner's batch select. */
  filter?: ReactNode;
}) {
  const fetcher = useCallback(
    () => getInterventionEffectiveness({ institution_id: institutionId, batch_id: batchId }),
    [institutionId, batchId],
  );
  const { data, error, loading, reload } = useAsync(fetcher);
  const owner = variant === "owner";

  if (!data && loading) return <CardSkeleton rows={4} label="Loading intervention effectiveness…" className={className} />;

  return (
    <Panel
      id={`effect-title-${compact ? "c" : "o"}`}
      className={className}
      title={compact ? "Action effectiveness" : "Intervention effectiveness"}
      icon={HandHeart}
      subtitle="Mastery change at the next test for topics with an action, against topics without one. Observational, not causal."
      action={filter || data?.is_demo ? <>{filter}{data?.is_demo ? <SamplePill /> : null}</> : null}
    >
      {error ? <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} /> : null}
      {data ? (
        <EffectivenessBody
          data={data}
          compact={compact}
          owner={owner}
          hideCalibration={hideCalibration}
          atRiskFollowThrough={atRiskFollowThrough}
        />
      ) : null}
    </Panel>
  );
}
