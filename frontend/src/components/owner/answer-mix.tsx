"use client";

import { Donut } from "@/components/charts";
import { ChartPie, CircleCheck, TriangleAlert } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Tag } from "@/components/ui/tag";
import { btn } from "@/components/ui/styles";
import { MINUS } from "@/lib/format";
import type { OwnerExamBehaviour } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt } from "./format";

/**
 * "How students answered": every negatively-marked MCQ on each student's latest test, split into
 * right, wrong and left blank (a donut), with the attempt accuracy against the break-even. The
 * per-batch detail is in the Exam behaviour tab.
 */
export function AnswerMix({
  behaviour,
  onOpenDetail,
  className,
}: {
  behaviour: OwnerExamBehaviour | null;
  onOpenDetail?: () => void;
  className?: string;
}) {
  const o = behaviour?.overall ?? null;
  if (!o || o.mcqs <= 0) return null;
  const total = o.correct + o.wrong + o.blank || o.mcqs;
  const scheme = (o.scheme ?? "+4/-1").replace("-", MINUS);
  const breakEven = o.break_even !== null && o.break_even !== undefined ? fmt(o.break_even * 100, 0) : null;
  const studentsText = `${o.students} student${o.students === 1 ? "" : "s"}`;

  return (
    <Panel
      title="Answer Mix"
      icon={ChartPie}
      description={`Latest MCQ tests · ${studentsText}`}
      className={className}
    >
      <dl className="mb-3 grid grid-cols-2 gap-3 rounded-control border border-border bg-kpi p-3">
        <div className="min-w-0"><dt className="text-xs text-fg-muted">Right when answered</dt><dd className="text-figure font-extrabold text-heading">{fmt(o.accuracy_pct, 0)}%</dd></div>
        <div className="min-w-0"><dt className="text-xs text-fg-muted">Marks lost / student</dt><dd className="text-figure font-extrabold text-heading">{fmt(o.marks_lost_per_student, 0)}</dd></div>
      </dl>
      {o.accuracy_pct !== null && o.break_even !== null ? <Tag tone={o.accuracy_pct >= o.break_even * 100 ? "ok" : "warn"} icon={o.accuracy_pct >= o.break_even * 100 ? CircleCheck : TriangleAlert} className="mb-3">{o.accuracy_pct >= o.break_even * 100 ? "At or above break-even" : "Below break-even"}</Tag> : null}
      <Donut
        centerValue={String(total)}
        centerLabel="questions"
        label={`${o.correct} right, ${o.wrong} wrong and ${o.blank} left blank, of ${total} questions.`}
        segments={[
          { label: "Right", value: o.correct, tone: "good" },
          { label: "Wrong", value: o.wrong, tone: "critical" },
          { label: "Left blank", value: o.blank, tone: "blank" },
        ]}
      />
      {breakEven !== null ? (
        <Notice className="mt-3">
          At <span className="whitespace-nowrap tabular-nums">{scheme}</span> an answer pays from{" "}
          <span className="whitespace-nowrap tabular-nums">{breakEven}%</span> accuracy (break-even).
        </Notice>
      ) : null}
      {onOpenDetail ? (
        <button type="button" onClick={onOpenDetail} className={cn(btn.quiet, "-ml-3 mt-1")}>
          Exam behaviour by batch
        </button>
      ) : null}
    </Panel>
  );
}
