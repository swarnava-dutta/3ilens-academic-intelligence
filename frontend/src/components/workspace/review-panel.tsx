"use client";

import type { staffRoutes } from "@/lib/staff-routes";
import { Gauge } from "lucide-react";
import { useOcrThreshold } from "@/components/app-shell";
import { BarList } from "@/components/charts";
import { Panel } from "@/components/ui";
import { formatConfidence } from "@/lib/format";
import type { Submission } from "@/lib/types";
import { reviewHold } from "@/lib/utils";
import { hasAnswersToConfirm } from "./format";

/** Sheets in the confidence chart. */
const CHART_SHEETS = 6;

/** Staff open reports in the teacher view (it keeps the navigation and the review tools). */
export function staffReportHref(staff: ReturnType<typeof staffRoutes>, id: number): string {
  return staff.report(id);
}

function pagesText(pages: number[]): string {
  return pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.join(", ")}`;
}

/** One short line on why a sheet is held ("Page 3 read below 70%"). */
export function reviewReasonShort(s: Submission, threshold: number): string {
  if (hasAnswersToConfirm(s)) {
    const answers = s.low_confidence_answers ?? 0;
    return `${answers} ${answers === 1 ? "answer" : "answers"} to confirm before release`;
  }
  if (s.review_reason === "questions_missing") return "No questions: upload the question paper";
  const hold = reviewHold(s, threshold);
  const gate = Math.round(threshold * 100);
  if (hold === "paper") {
    if (s.review_reason === "paper_reordered") return "Another code or set of the paper";
    if (s.review_reason === "paper_mismatch") return "A different paper from the answer key";
    return "Paper does not match the answer key";
  }
  if (hold === "no_answers") return "No answer matched the key; check the key";
  if (hold === "confidence") {
    const pages = s.flagged_pages ?? [];
    if (pages.length) {
      const text = pagesText(pages);
      return `${text.charAt(0).toUpperCase()}${text.slice(1)} read below ${gate}%`;
    }
    return `Read at ${formatConfidence(s.ocr_confidence)}, below ${gate}%`;
  }
  return s.error_message?.trim() || "Held for a check";
}

/**
 * How clearly the latest sheets were read, against the review line (Technical details). Bars only
 * when the figures differ: identical readings are one sentence.
 */
export function ReadQuality({ submissions }: { submissions: Submission[] | null }) {
  const threshold = useOcrThreshold();
  const gate = Math.round(threshold * 100);
  const measured = (submissions ?? [])
    .filter((s) => s.ocr_confidence !== null && !(s.ocr_confidence === 0 && reviewHold(s, threshold) === "no_answers"))
    .slice(0, CHART_SHEETS);
  if (!measured.length) return null;
  const values = measured.map((s) => Math.round((s.ocr_confidence ?? 0) * 100));
  const nameCount = new Map<string, number>();
  for (const s of measured) nameCount.set(s.student_name, (nameCount.get(s.student_name) ?? 0) + 1);
  const same = values.every((v) => v === values[0]);

  return (
    <Panel titleId="read-quality-title" title="Read Quality" icon={Gauge}>
      {same ? (
        <p className="mt-2 text-fg-muted">
          {measured.length === 1 ? "The latest sheet was" : `The latest ${measured.length} sheets were all`} read at{" "}
          <span className="whitespace-nowrap font-medium tabular-nums text-heading">{values[0]}%</span> average confidence. Any page
          below {gate}% sends a sheet to review.
        </p>
      ) : (
        <>
          <p className="mt-1 mb-3 text-xs text-fg-muted">
            Average read confidence per sheet. The line marks {gate}%: any page below it sends the sheet to review.
          </p>
          <BarList
            unit="%"
            items={measured.map((s, i) => ({
              label: (nameCount.get(s.student_name) ?? 0) > 1 ? `${s.student_name}, #${s.id}` : s.student_name,
              value: values[i],
              max: 100,
              target: gate,
              tone: values[i] < gate ? ("warning" as const) : ("default" as const),
            }))}
          />
        </>
      )}
    </Panel>
  );
}
