"use client";

import { ChartPie, LayoutList, Target, Timer, Trophy } from "lucide-react";
import type { ReactNode } from "react";
import { DataTable, Donut, KpiBand, LinkButton, Notice, Panel, type DataTableColumn } from "@/components/ui";
import { MINUS, plural } from "@/lib/format";
import { incompleteText } from "@/lib/attempt-scope";
import { routes } from "@/lib/routes";
import type { MockQuestion, MockSolution, SectionScore, TestKind } from "@/lib/types";
import { AnswerReview } from "./answer-review";
import { PATTERNS, duration, fmtDate, sectionsOf, signed } from "./format";
import { SubjectDot } from "./section-pills";
import type { SubmittedAttempt } from "./take-test-view";

type SectionRow = SectionScore & { name: string; max: number; total: number };

const COLUMNS: DataTableColumn<SectionRow>[] = [
  {
    key: "name",
    header: "Section",
    cell: (r) => (
      <span className="inline-flex items-center gap-1.5 font-semibold text-heading">
        <SubjectDot section={r.name} />
        {r.name}
      </span>
    ),
  },
  { key: "correct", header: "Correct", align: "right", cell: (r) => r.correct },
  { key: "wrong", header: "Wrong", align: "right", cell: (r) => r.wrong },
  { key: "blank", header: "Not answered", align: "right", hideBelow: "sm", cell: (r) => r.blank },
  {
    key: "score",
    header: "Score",
    align: "right",
    cell: (r) => (
      <span className="inline-flex flex-col items-end gap-1 whitespace-nowrap">
        <span>
          <span className="font-semibold text-heading">{signed(r.score)}</span>
          <span className="text-fg-muted">/{r.max}</span>
        </span>
        <span aria-hidden className="block h-[9px] w-20 overflow-hidden rounded-control bg-line [print-color-adjust:exact]">
          <span className="block h-full rounded-control bg-track" style={{ width: `${r.max ? (Math.max(r.score, 0) / r.max) * 100 : 0}%` }} />
        </span>
      </span>
    ),
  },
];

/** "NEET pattern" for a mock, "Practice test" otherwise. */
function paperLabel(kind: TestKind, pattern: string | null): string {
  if (kind === "practice") return "Practice test";
  const p = PATTERNS.find((x) => x.value === pattern);
  return p ? `${p.label} pattern` : "Full mock";
}

/**
 * The submitted attempt: the score band (score out of the maximum first, then accuracy and time
 * used, with one basis line), a donut of correct, wrong and not answered beside the score by
 * section, then every answer against the key (AnswerReview, opening on the wrong answers). Worked
 * solutions are shown only to staff.
 */
export function AttemptResult({
  questions,
  kind,
  pattern,
  attempt,
  reportHref = null,
  back = null,
  actions,
  notice,
  audience = "staff",
}: {
  questions: MockQuestion[];
  kind: TestKind;
  pattern: string | null;
  attempt: SubmittedAttempt;
  /** The full report of the filed sheet. */
  reportHref?: string | null;
  back?: { href: string; label: string } | null;
  /** More actions after the report link (the generator's "New test"). */
  actions?: ReactNode;
  /** A line above the band (the generator says the test was not saved). */
  notice?: ReactNode;
  audience?: "student" | "staff";
}) {
  const { out } = attempt;
  const sections = sectionsOf(questions);
  const answered = out.correct + out.wrong;
  const rows: SectionRow[] = sections.map(([name, idx]) => ({
    name,
    total: idx.length,
    max: idx.length * 4,
    ...(out.per_section[name] ?? { correct: 0, wrong: 0, blank: idx.length, score: 0 }),
  }));
  const solutions: Record<string, MockSolution> = audience === "student" ? {} : out.solutions ?? {};
  const doubted = questions.filter((q) => solutions[q.qid]?.note.trim()).length;
  const dropped = questions.filter((q) => q.qid in out.answer_key && !out.answer_key[q.qid].length).length;
  const basis = [
    paperLabel(kind, pattern),
    plural(questions.length, "question"),
    `submitted ${fmtDate(attempt.submittedAt)} ${
      attempt.timeUp
        ? `when time ran out (${duration(attempt.usedMs / 1000)})`
        : `after ${duration(attempt.usedMs / 1000)}`
    }`,
    `marked +4 correct, ${MINUS}1 wrong, 0 not answered`,
  ].join(", ");
  const partialNotice = audience === "student" && out.partial_attempt ? (
    <Notice tone="warn">{incompleteText({ full: out.correct, partial: 0, zero: out.wrong, blank: out.blank, mapped: questions.length, attempted: questions.filter((q) => attempt.answers[q.qid]?.length && !(q.qid in out.answer_key && !out.answer_key[q.qid].length)).length, total_questions: questions.length, bonus: dropped })}. It is kept apart from your trends and full-test figures.</Notice>
  ) : null;

  if (audience === "student" && out.result_withheld) {
    return (
      <div className="space-y-4">
        <Notice tone="info">Submitted. Your answers are locked. Your teacher checks the marks and releases the result; it then appears under Reports.</Notice>
        {partialNotice}
        <LinkButton href={routes.student.reports} variant="primary">Reports</LinkButton>
        {back ? <LinkButton href={back.href}>{back.label}</LinkButton> : null}
      </div>
    );
  }

  const pct = out.max_score ? Math.round((100 * out.score) / out.max_score) : 0;
  const many = sections.length > 1;

  return (
    <div className="space-y-4">
      {notice}
      {partialNotice}
      <KpiBand
        label="Your score"
        intro={{ title: "Result Summary", description: `${paperLabel(kind, pattern)} · ${plural(questions.length, "question")}` }}
        lead={{ label: "Score", value: signed(out.score), unit: `/${out.max_score}`, caption: `${signed(pct)}% of the maximum`, icon: Trophy }}
        items={[
          {
            label: "Accuracy",
            value: answered ? `${Math.round((100 * out.correct) / answered)}%` : "None answered",
            caption: `${out.correct} correct of ${answered} answered`,
            icon: Target,
          },
          {
            label: "Time Used",
            value: duration(attempt.usedMs / 1000),
            caption: attempt.timeUp ? "Time ran out" : "Submitted in time",
            captionTone: attempt.timeUp ? "warn" : "neutral",
            icon: Timer,
          },
        ]}
        basis={`${basis}.`}
      />

      {doubted ? (
        <Notice tone="warn" title="Provisional result">
          The printed answer key for {plural(doubted, "question")} may be wrong; the note under each solution says why.
          Your teacher may change these marks.
        </Notice>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {reportHref ? (
          <LinkButton href={reportHref} variant="primary">
            Open full report
          </LinkButton>
        ) : null}
        {actions}
        {back ? (
          <LinkButton href={back.href} variant={reportHref || actions ? "secondary" : "primary"}>
            {back.label}
          </LinkButton>
        ) : null}
      </div>

      <div className={many ? "grid gap-4 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] min-[1101px]:items-start" : "max-w-xl"}>
        <Panel title="Answer Outcomes" icon={ChartPie} description={`${plural(answered, "question")} answered of ${questions.length}`}>
          <Donut
            label="Answer outcomes"
            legend
            size={132}
            centre={{ value: out.correct, label: "Correct" }}
            segments={[
              { label: "Correct", value: out.correct, color: "right" },
              { label: "Wrong", value: out.wrong, color: "wrong" },
              { label: "Not answered", value: out.blank, color: "blank" },
            ]}
          />
        </Panel>
        {many ? (
          <Panel title="Score by Section" icon={LayoutList} flush>
            <DataTable caption="Score by section" columns={COLUMNS} rows={rows} rowKey={(r) => r.name} />
          </Panel>
        ) : null}
      </div>

      <AnswerReview
        questions={questions}
        answers={attempt.answers}
        answerKey={out.answer_key}
        solutions={solutions}
        dropped={dropped}
        showSolutions={audience !== "student"}
      />
    </div>
  );
}
