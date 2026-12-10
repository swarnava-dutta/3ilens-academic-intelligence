"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { Tag, inlineTap, link, tapTarget, type Tone } from "@/components/ui";
import { isPartialCounts } from "@/lib/attempt-scope";
import { routes } from "@/lib/routes";
import { useReportView } from "./report-view-mode";
import { LABELS, subjectsCovered } from "@/components/student/format";
import type { Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtISTDate } from "./format";
import { FOLD, openFoldAndScroll } from "./report-events";
import { keyIsDraft } from "./use-rubric";

export type ConfidenceLevel = "High" | "Moderate" | "Limited";

type Strength = "good" | "some" | "thin";

interface Factor {
  key: string;
  strength: Strength;
  text: string;
}

/** Days after which the evidence is described as dated (with a new test suggested). */
const DATED_DAYS = 30;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Confidence in assessment (journeys S37, D13): High, Moderate or Limited, from how much evidence
 * there is, how well the answers were read, the answer key, how the questions map to chapters, and
 * how recent the test is. It describes the evidence, never the chance of a result: no rank and no
 * probability. Limited means the evidence is thin, not that the marks are wrong.
 */
export function assessmentConfidence(result: Result, hardToRead: number, now = Date.now()): {
  level: ConfidenceLevel;
  factors: Factor[];
} {
  const qs = result.question_evaluations.filter((q) => q.result_kind !== "bonus");
  const answered = qs.filter((q) => ((q.student_answer ?? "").trim() || q.selected_option) && q.result_kind !== "blank").length;
  const n = answered;
  const factors: Factor[] = [];

  factors.push(
    isPartialCounts(result.outcome_counts)
      ? { key: "amount", strength: "thin", text: `Only ${plural(n, "answer", "answers")} given.` }
      : n >= 90
      ? { key: "amount", strength: "good", text: `${plural(n, "answer", "answers")} given.` }
      : n >= 30
        ? { key: "amount", strength: "some", text: `${plural(n, "answer", "answers")} given, part of a paper.` }
        : { key: "amount", strength: "thin", text: `Only ${plural(n, "answer", "answers")} given.` },
  );

  if (!result.submission.is_demo) {
    const share = answered > 0 ? hardToRead / answered : 0;
    factors.push(
      hardToRead === 0
        ? {
            key: "reading",
            strength: "good",
            text: answered > 0 ? "No unconfirmed hard-to-read answers remain." : "No answers were given to check.",
          }
        : share <= 0.05
          ? { key: "reading", strength: "some", text: `${plural(hardToRead, "answer was", "answers were")} hard to read.` }
          : { key: "reading", strength: "thin", text: `${plural(hardToRead, "answer was", "answers were")} hard to read.` },
    );
  }

  factors.push(
    result.rubric.source === "saved_test"
      ? { key: "key", strength: "good", text: "Marked against a verified bank key (the past papers' printed answers)." }
      : result.release.status === "RELEASED"
      ? { key: "key", strength: "good", text: "A teacher checked and released these marks." }
      : result.rubric.status === "FACULTY_APPROVED"
        ? { key: "key", strength: "good", text: "The answer key was approved by a teacher." }
        : !keyIsDraft(result.rubric)
          ? { key: "key", strength: "good", text: "The answer key is the saved test's, from the past papers' printed keys." }
          : {
            key: "key",
            strength: "some",
            text: "The answer key was drafted from the paper and is not checked by a teacher yet.",
          },
  );

  const focus = result.focus_topics;
  if (focus?.level === "subject") {
    factors.push({
      key: "mapping",
      strength: "some",
      text: "Questions could be placed by subject only, not by chapter.",
    });
  } else {
    const thinRows = result.topic_mastery.filter((r) => r.questions.length < 3).length;
    factors.push(
      thinRows > 0
        ? {
            key: "mapping",
            strength: "some",
            text: `${plural(thinRows, "chapter rests", "chapters rest")} on fewer than 3 questions.`,
          }
        : { key: "mapping", strength: "good", text: "Each question is placed in its chapter." },
    );
  }
  if (subjectsCovered(result.subject_rollup.map((s) => s.subject)) < 3) factors.push({ key: "scope", strength: "some", text: "This test covers part of the syllabus. Other subjects still need assessment." });

  const when = result.report_meta.executed_at || result.submission.updated_at;
  const age = when ? Math.floor((now - Date.parse(when)) / 86_400_000) : 0;
  factors.push(
    !when || !Number.isFinite(Date.parse(when))
      ? { key: "recency", strength: "thin", text: "Assessment date was not recorded." }
      : age > DATED_DAYS
      ? { key: "recency", strength: "some", text: `Last assessed on ${fmtISTDate(when)}. A new test brings it up to date.` }
      : { key: "recency", strength: "good", text: `Assessed on ${fmtISTDate(when)}.` },
  );

  const level: ConfidenceLevel = factors.some((f) => f.strength === "thin")
    ? "Limited"
    : factors.some((f) => f.strength === "some")
      ? "Moderate"
      : "High";
  return { level, factors };
}

const LEVEL_TAG: Record<ConfidenceLevel, { tone: Tone; text: string }> = {
  High: { tone: "ok", text: "Strong evidence" },
  Moderate: { tone: "warn", text: "Some limits" },
  Limited: { tone: "bad", text: "Thin evidence" },
};

/** The panel body: the level with a pill, then each reason with a mark that does not rely on colour. */
export function ConfidenceInAssessment({
  result,
  hardToRead,
  className,
}: {
  result: Result;
  hardToRead: number;
  className?: string;
}) {
  const [now] = useState(() => Date.now());
  const { area, teacher } = useReportView();
  const { level, factors } = assessmentConfidence(result, hardToRead, now);
  return (
    <div className={cn("space-y-3", className)}>
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-figure font-extrabold tracking-[-0.04em] text-heading">{level}</span>
        <Tag tone={LEVEL_TAG[level].tone}>{LEVEL_TAG[level].text}</Tag>
      </p>
      <ul className="space-y-1.5">
        {factors.map((f) => (
          <li key={f.key} className="flex items-start gap-2 text-dense text-fg">
            {f.strength === "good" ? (
              <CircleCheck className="mt-px size-4 shrink-0 text-success" strokeWidth={1.75} aria-hidden />
            ) : (
              <CircleAlert className="mt-px size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
            )}
            <span className="min-w-0">
              <span className="sr-only">{f.strength === "good" ? "Adds confidence: " : "Limits confidence: "}</span>
              {f.text}
              {/* The one place the page counts the hard-to-read answers, so it carries the way to check them. */}
              {teacher && f.key === "reading" && hardToRead > 0 ? (
                <>
                  {" "}
                  <button type="button" onClick={() => openFoldAndScroll(FOLD.review)} className={cn(link, inlineTap, "print:hidden")}>
                    Check answers
                  </button>
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-fg-muted">
        {level === "High"
          ? "How sure these results are, from the evidence behind them. It is not a prediction of the exam."
          : "This is about how much evidence there is, not whether the marks are right."}
      </p>
      {area === "student" ? <Link href={routes.student.newTest} className={cn(link, tapTarget, "text-dense")}>{LABELS.newTest}</Link> : null}
    </div>
  );
}
