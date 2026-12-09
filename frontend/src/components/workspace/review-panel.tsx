"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import Link from "next/link";
import { ClipboardCheck, Gauge } from "lucide-react";
import { useOcrThreshold } from "@/components/app-shell";
import { BarList } from "@/components/charts";
import { EmptyState, link, nameLink, Notice, Panel, Skeleton, Tag, tapTarget } from "@/components/ui";
import { formatConfidence } from "@/lib/format";
import type { Submission } from "@/lib/types";
import { cn, reviewHold } from "@/lib/utils";
import { hasAnswersToConfirm, needsTeacher } from "./format";

/** Most review rows listed here; the rest are one click away in the queue. */
const MAX_LISTED = 3;
/** Sheets in the confidence chart. */
const CHART_SHEETS = 6;
/** Anchor of this panel (the summary band's lead figure links here). */
export const REVIEW_PANEL_ID = "review";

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

/**
 * The 4-column module beside the upload panel: the sheets that need your input (the band's lead
 * figure) with the reason for each, and any failed sheets. How clearly the sheets were read sits
 * under Technical details (ReadQuality).
 */
export function ReviewPanel({
  submissions,
  error = null,
}: {
  submissions: Submission[] | null;
  /** The queue could not be loaded: say so instead of showing a loading skeleton. */
  error?: string | null;
}) {
  const staff = useStaffRoutes();
  const threshold = useOcrThreshold();

  const review = (submissions ?? []).filter(needsTeacher);
  const toConfirm = review.some(hasAnswersToConfirm);
  const held = review.some((s) => s.status === "HUMAN_REVIEW_REQUIRED");
  const description = [
    toConfirm ? "Answers to confirm before release" : null,
    held ? "Held before grading" : null,
  ].filter(Boolean).join(" · ");
  const failed = (submissions ?? []).filter((s) => s.status === "FAILED").length;

  return (
    <Panel
      id={REVIEW_PANEL_ID}
      className="scroll-mt-4"
      title="Needs review"
      icon={ClipboardCheck}
      tone="plan"
      description={description || undefined}
    >
      {submissions === null && error ? (
        <p className="text-dense text-fg-muted">The sheets could not be loaded. They appear here once the server answers.</p>
      ) : submissions === null ? (
        <div aria-busy="true" className="space-y-2">
          <span className="sr-only">Loading</span>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : review.length === 0 ? (
        <EmptyState title="No sheet needs your input." />
      ) : (
        <ul className="-mt-1 divide-y divide-border-soft">
          {review.slice(0, MAX_LISTED).map((s) => {
            const confirm = hasAnswersToConfirm(s);
            const reason = reviewReasonShort(s, threshold);
            return (
              <li key={s.id} className="py-2.5">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <Link href={staffReportHref(staff, s.id)} className={cn(nameLink, tapTarget, "min-w-0 max-w-full flex-1 text-sm max-[700px]:min-h-11!")} title={s.student_name}>
                    <span className="min-w-0 truncate">{s.student_name}</span>
                  </Link>
                  <Link
                    href={staffReportHref(staff, s.id)}
                    className={cn(link, tapTarget, "shrink-0 whitespace-nowrap text-xs max-[700px]:min-h-11!")}
                    aria-label={`Open review for the sheet of ${s.student_name}`}
                  >
                    Open review
                  </Link>
                </div>
                <div className="mt-1 flex min-w-0 flex-wrap gap-2">
                  <Tag tone="warn" className="max-w-full shrink-0 whitespace-nowrap" title={reason}>
                    {confirm ? `${s.low_confidence_answers ?? 0} to confirm` : "Held before grading"}
                  </Tag>
                </div>
                {!confirm ? <p className="mt-1 line-clamp-2 text-xs text-fg-muted" title={reason}>{reason}</p> : null}
              </li>
            );
          })}
        </ul>
      )}

      {review.length > MAX_LISTED ? (
        <a href="#queue-review-all" className={cn(link, tapTarget, "mt-2 whitespace-nowrap text-xs max-[700px]:min-h-11!")}>
          View all {review.length} in the queue
        </a>
      ) : null}

      {failed > 0 ? (
        <Notice tone="bad" className="mt-3">
            {failed === 1 ? "1 sheet" : `${failed} sheets`} could not be processed.{" "}
            <a href="#queue-failed" className={link}>
              Retry from the list
            </a>
        </Notice>
      ) : null}

    </Panel>
  );
}
