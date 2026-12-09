"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { BookOpen, ChartPie, Download, FileDown, Gauge, LayoutGrid, Lightbulb, MessageCircle, Printer, Scale, ShieldCheck, Target } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, Panel, buttonClass, link } from "@/components/ui";
import { errorMessage, getCohort, reportPdfUrl } from "@/lib/api";
import { myReportPdfUrl } from "@/lib/me-api";
import type { Delivery, ReleaseInfo, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { routes } from "@/lib/routes";
import { incompleteText, isPartialCounts } from "@/lib/attempt-scope";
import { CohortComparison, ScorePosition, type CohortState } from "./analytics/cohort-charts";
import { ConfidenceInAssessment } from "./confidence";
import { PlanLoad, ProjectedGain } from "./analytics/topic-charts";
import { Notice } from "./dialog";
import { EvidenceTraceCard } from "./evidence-trace";
import { Fold, FoldGroup } from "./fold";
import { fmtMarks, hardToReadCount, plannedMinutesText } from "./format";
import { ExamTechnique, techniqueTeaser } from "./more/exam-technique";
import { ProcessingAudit } from "./more/processing-audit";
import { ReadingQuality, readingTeaser } from "./more/reading-quality";
import { ReviewRelease, reviewTeaser } from "./more/review-release";
import { TeachingActions, teachingTeaser } from "./more/teaching-actions";
import { TopicTable, topicTeaser } from "./more/topic-table";
import { normalizeResult } from "./normalize";
import { PendingActions } from "./pending-actions";
import { PrintFooter, ProvisionalNotice, ReportSubmissionProvider, releaseText } from "./provisional-banner";
import { QuestionEvaluationsCard } from "./question-evaluations";
import { FOLD } from "./report-events";
import { ReportViewProvider, useReportView, type ReportArea } from "./report-view-mode";
import { RoiLab, WeeklyCalendar } from "./roi-lab";
import { ReportSection, SectionNav, scrollMargin } from "./section-nav";
import { SourcePagesViewer } from "./source-pages";
import { SourcesPanel } from "./sources-panel";
import { CompactHeader, PracticeSharing } from "./summary/compact-header";
import { FocusList, routeLine } from "./summary/focus-list";
import { KeyInsights, shownInsights } from "./summary/key-insights";
import { MarksLost } from "./summary/marks-lost";
import { QuestionGrid } from "./summary/question-grid";
import { ScoreBand, ScoreHero } from "./summary/score-hero";
import { StrengthsGaps, hasStrengthsGaps } from "./summary/strengths-gaps";
import { SubjectCards } from "./summary/subject-cards";
import { rubricPrompts, useRubric } from "./use-rubric";
import { VoiceAnswerCard } from "./voice-answer";
import { WhatsAppDialog } from "./whatsapp-dialog";

/** The batch charts. Mounted when their fold first opens, so /api/cohort is fetched only then. */
function BatchComparison({ result }: { result: Result }) {
  const { batch_id, rubric_id } = result.submission;
  const [cohort, setCohort] = useState<CohortState>({ status: "loading" });
  useEffect(() => {
    let live = true;
    getCohort({ batch_id, rubric_id })
      .then((data) => live && setCohort({ status: "ready", data }))
      .catch((err) => live && setCohort({ status: "error", message: errorMessage(err) }));
    return () => {
      live = false;
    };
  }, [batch_id, rubric_id]);
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-2">
      <CohortComparison result={result} cohort={cohort} />
      <ScorePosition result={result} cohort={cohort} />
    </div>
  );
}

/** "Hydrocarbons 540 min, Waves 210 min and 6 more" in focus order, the checkpoint last. */
function weekSplit(result: Result, shown = 3): string {
  const plan = result.study_plan;
  const minutes = new Map<string, number>();
  for (const d of plan.weekly_calendar) for (const b of d.blocks) minutes.set(b.topic, (minutes.get(b.topic) ?? 0) + b.minutes);
  const rank = new Map(plan.focus.map((t, i) => [t.topic, i]));
  return [...minutes]
    .sort((a, b) => Number(!rank.has(a[0])) - Number(!rank.has(b[0])) || b[1] - a[1] || (rank.get(a[0]) ?? 0) - (rank.get(b[0]) ?? 0))
    .map(([topic, m]) => `${topic} ${m} min`)
    .reduce((parts: string[], part, i, all) => {
      if (i < shown) parts.push(part);
      else if (i === shown) parts.push(`and ${all.length - shown} more`);
      return parts;
    }, [])
    .join(", ");
}

/**
 * Completed report. The area decides the view: a student sees the student view of their own report;
 * staff open the teacher view, with "Preview as student". On top: the page header (breadcrumbs, the
 * student, the test, the view switch, Download PDF and More), a one-line release notice, the
 * Executive Summary band (the score out of the paper's total and the KPIs behind it) and the section
 * tabs. Then rows of panels, as on the dashboard: the priorities for final exam preparation (each with
 * Do it now and Do it later for the student, "Add to student's plan" for staff) beside why marks were
 * lost, the score against the target and the confidence in this assessment; strengths and gaps
 * in the right stack; pending actions across the main column; marks by subject; every question.
 * A sticky side column holds the key takeaways and Download & Share (it moves before the subject
 * and question panels below 1101 px). Then "More details" folds, closed by
 * default. The teacher view adds the folded "Teacher tools" (review, the study time planner, teaching
 * actions, reading quality, processing). Release and delivery changes made on the page update the
 * notice and the print footer without a reload.
 */
export function ReadyReport({
  area = "institute",
  ...props
}: {
  area?: ReportArea;
  result: Result;
  /** Set when an archived version is open. */
  version?: number;
  onReload?: () => void;
  /** A <Breadcrumbs> for the page header. */
  breadcrumbs?: ReactNode;
}) {
  return (
    <ReportViewProvider area={area}>
      <ReportSubmissionProvider submission={props.result.submission}>
        <ReportBody {...props} />
      </ReportSubmissionProvider>
    </ReportViewProvider>
  );
}

function ReportBody({
  result: raw,
  version,
  onReload,
  breadcrumbs,
}: {
  result: Result;
  version?: number;
  onReload?: () => void;
  breadcrumbs?: ReactNode;
}) {
  const staff = useStaffRoutes();
  const base = useMemo(() => normalizeResult(raw), [raw]);
  const prompts = rubricPrompts(useRubric(base.rubric.id));
  const { teacher, area } = useReportView();
  const [release, setRelease] = useState<ReleaseInfo>(base.release);
  const [sent, setSent] = useState<Delivery[]>([]);
  const [whatsAppOpen, setWhatsAppOpen] = useState(false);

  const sentIds = new Set(sent.map((d) => d.id));
  const deliveries = [...sent, ...base.deliveries.filter((d) => !sentIds.has(d.id))];
  const result: Result = { ...base, release, deliveries };
  const isDemo = result.submission.is_demo;
  const archived = version !== undefined || raw.superseded === true;
  // The server's median of the other graded students on this test (null below 5 of them).
  const median = result.score_band?.batch_median_marks ?? null;
  const insights = shownInsights(result.key_insights ?? [], [], {
    subjects: result.subject_rollup.length > 0,
    gain: (result.focus_topics?.rows.length ?? 0) > 0,
  });
  const pages = result.submission.page_count;
  const plan = result.study_plan;
  const focus = result.focus_topics;
  const focusRows = focus?.rows.length ?? 0;
  const target = focus?.target_pct ?? 85;
  const hardToRead = isDemo ? 0 : hardToReadCount(result);
  const hasWeek = plan.weekly_calendar.some((d) => d.blocks.length);
  // Under 30 answers, minutes per chapter would be false precision (630 min from a 10-question drill).
  const thinWeek = (result.outcome_counts.attempted ?? 0) < 30;
  const chapters = focus?.level === "chapter";

  const what = chapters ? (focusRows === 1 ? "chapter" : "chapters") : focusRows === 1 ? "subject" : "subjects";
  const focusDescription =
    routeLine(result) ??
    (focusRows > 1
      ? `The ${focusRows} ${what} below ${target}% on this test, ranked by the marks reaching ${target}% would add.`
      : focusRows === 1
        ? `Below ${target}% on this test: the marks reaching ${target}% would add.`
        : undefined);

  const pdfHref = area === "student" ? myReportPdfUrl(result.submission.id) : reportPdfUrl(result.submission.id);
  const share = !archived && area !== "student";
  const targetPanel = (
    <Panel
      icon={Gauge}
      title="Score Against the Target"
      description={
        result.score_band
          ? `Levels come from the score and from chapters: 2 or more chapters below 40% move a student down a level.${
              result.outcome_counts.total_questions < 45
                ? ` A ${result.outcome_counts.total_questions}-question test is a rough guide: the levels are set for full papers.`
                : ""
            }`
          : undefined
      }
      className="print:break-inside-avoid"
    >
      <ScoreHero result={result} />
    </Panel>
  );
  const confidencePanel = (
    <Panel
      id="confidence"
      icon={ShieldCheck}
      title="Confidence in Assessment"
      className={cn("print:break-inside-avoid", scrollMargin)}
    >
      <ConfidenceInAssessment result={result} hardToRead={hardToRead} />
    </Panel>
  );

  return (
    <div className="space-y-4 pb-20 md:pb-0 print:space-y-3 print:pb-0">
      <CompactHeader
        result={result}
        version={version}
        breadcrumbs={breadcrumbs}
        onWhatsApp={() => setWhatsAppOpen(true)}
        onRenamed={() => onReload?.()}
      />
      {result.submission.self_reported_started_at || result.submission.self_reported_finished_at ? (
        <p className="text-dense text-fg-muted">
          Self-reported: started {selfReportedTime(result.submission.self_reported_started_at)}, finished {selfReportedTime(result.submission.self_reported_finished_at)} (not verified)
        </p>
      ) : null}
      {archived ? (
        <Notice tone="info">
          <span className="font-semibold text-heading">
            Superseded{raw.superseded_by ? ` by version ${raw.superseded_by}` : ""}.
          </span>{" "}
          This is archived version {version}; review and release apply to the current version only.{" "}
          <Link
            href={area === "student" ? routes.student.report(result.submission.id) : staff.report(result.submission.id)}
            className={link}
          >
            Open the current version
          </Link>
        </Notice>
      ) : null}
      <ProvisionalNotice
        release={release}
        rubric={result.rubric}
        isDemo={isDemo}
        hardToRead={hardToRead}
        incomplete={isPartialCounts(result.outcome_counts) ? (
          <><strong>{incompleteText(result.outcome_counts)}.</strong> Not used for trends or class figures.</>
        ) : undefined}
      />

      <ReportSection id="summary" title="Summary" hideTitle>
        <ScoreBand result={result} />
      </ReportSection>

      <SectionNav />

      <div className="grid grid-cols-1 items-start gap-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(205px,17%)] print:grid-cols-1">
        <div className="grid min-w-0 grid-cols-1 gap-3 max-[1100px]:contents">
          <div className="grid grid-cols-1 items-start gap-3 max-[1100px]:order-1 min-[701px]:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)] print:grid-cols-1">
            <div className="grid min-w-0 content-start gap-3">
              <Panel
                id="focus"
                icon={Target}
                tone="plan"
                title="Priority for final exam preparation"
                description={
                  !archived && area === "student"
                    ? [focusDescription, "Do it now starts a 10-question test from past NEET papers on that chapter."]
                        .filter(Boolean)
                        .join(" ")
                    : focusDescription
                }
                className={scrollMargin}
              >
                <FocusList result={result} actions={!archived} keepWarm={!hasStrengthsGaps(result)} />
              </Panel>
              {teacher ? targetPanel : confidencePanel}
            </div>
            <div className="grid min-w-0 content-start gap-3">
              <Panel id="why-lost" icon={ChartPie} title="Why Marks Were Lost" className={cn("print:break-inside-avoid", scrollMargin)}>
                <MarksLost result={result} />
              </Panel>
              {teacher ? confidencePanel : targetPanel}
              {hasStrengthsGaps(result) ? (
                <Panel icon={Scale} title="Strengths & Gaps" className="print:break-inside-avoid">
                  <StrengthsGaps result={result} />
                </Panel>
              ) : null}
            </div>
          </div>
          {archived ? null : (
            <PendingActions
              studentKey={result.submission.student_ref}
              hideWhenEmpty
              readOnly={area !== "student"}
              title={area === "student" ? "Your Pending Actions" : "The Student's Pending Actions"}
              className={cn("max-[1100px]:order-1 print:hidden", scrollMargin)}
            />
          )}
          <Panel
            id="subjects"
            icon={BookOpen}
            title="Marks by Subject"
            description="Right, wrong and blank in each subject · what negative marking took"
            className={cn("max-[1100px]:order-3", scrollMargin)}
          >
            <SubjectCards result={result} />
          </Panel>
          <Panel
            id="questions"
            icon={LayoutGrid}
            title={`All ${result.question_evaluations.length} Questions`}
            description="Select a question to see the marked option, the key and the page."
            className={cn("max-[1100px]:order-3", scrollMargin)}
          >
            <QuestionGrid result={result} />
          </Panel>
        </div>

        <aside aria-label="Takeaways and downloads" className="grid min-w-0 grid-cols-1 content-start items-start gap-3 self-start max-[1100px]:order-2 md:max-[1100px]:grid-cols-2 min-[1101px]:sticky min-[1101px]:top-4 print:static print:grid-cols-1">
          {insights.length ? (
            <Panel id="takeaways" icon={Lightbulb} title="Key Takeaways" className={cn("print:break-inside-avoid", scrollMargin)}>
              <KeyInsights insights={insights} counts={result.outcome_counts} />
            </Panel>
          ) : null}
          <Panel icon={Download} title="Download & Share" className={cn("print:hidden", !insights.length && "md:max-[1100px]:col-span-2")}>
            <div className="grid gap-2">
              {archived ? null : (
                <a href={pdfHref} className={cn(buttonClass("primary", "lg"), "w-full")}>
                  <FileDown className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                  Download PDF
                </a>
              )}
              <Button icon={Printer} size="lg" className="w-full" onClick={() => window.print()}>
                Print summary
              </Button>
              {share ? (
                <Button
                  icon={MessageCircle}
                  size="lg"
                  className="w-full border-0 bg-ok-600 text-white interactive:hover:border-0 interactive:hover:brightness-110"
                  onClick={() => setWhatsAppOpen(true)}
                >
                  Share on WhatsApp
                </Button>
              ) : null}
            </div>
            <p className="mt-2.5 text-xs text-fg-muted">
              {archived
                ? "An archived version only prints."
                : share
                  ? "The PDF has every section · WhatsApp sharing is simulated"
                  : "The PDF has every section · print saves this page"}
            </p>
            {area === "student" && result.submission.origin === "student" && !archived ? (
              <PracticeSharing key={result.submission.id} submission={result.submission} />
            ) : null}
          </Panel>
        </aside>
      </div>

      {/* L2: folded details */}
      <ReportSection id="more" title="More Details">
        <FoldGroup>
          {hasWeek ? (
            <Fold
              id={FOLD.plan}
              title="Your study plan this week"
              teaser={thinWeek ? "Needs a fuller test" : [
                `About ${plannedMinutesText(plan.planned_minutes_total ?? 0)}: ${weekSplit(result)}`,
              ]
                .filter(Boolean)
                .join(", ")}
            >
              {thinWeek ? (
                <p className="text-dense text-fg">
                  This test has {result.outcome_counts.attempted ?? 0} answers, too few to plan study minutes per chapter.
                  Work through the priorities above; a full test gives a weekly plan with a firmer basis.
                </p>
              ) : (
                <>
                  <p className="text-dense text-fg">
                    One or two short blocks a day, starting from the questions each block names, then a mini-test at the end
                    of the week. The minutes are planning aids, not measurements.
                  </p>
                  <WeeklyCalendar plan={plan} notes />
                </>
              )}
            </Fold>
          ) : null}
          <Fold id={FOLD.technique} title="Exam technique: attempts and negative marking" teaser={techniqueTeaser(result)}>
            <ExamTechnique result={result} />
          </Fold>
          {chapters ? (
            <Fold id={FOLD.topics} title="All chapters and topics" teaser={topicTeaser(result)}>
              <TopicTable result={result} />
            </Fold>
          ) : null}
          <Fold
            id={FOLD.questions}
            title="Every answer as read"
            teaser={`A searchable list of the ${result.question_evaluations.length} answers as they were read from the sheet${teacher ? ", with the evidence trail" : ""}`}
          >
            {teacher ? <EvidenceTraceCard result={result} prompts={prompts} /> : null}
            <QuestionEvaluationsCard
              questions={result.question_evaluations}
              prompts={prompts}
              threshold={result.extraction.threshold}
              isDemo={isDemo}
              submission={archived ? undefined : result.submission}
              onChanged={() => onReload ? onReload() : window.location.reload()}
            />
          </Fold>
          {isDemo && !result.voice ? null : (
            <Fold
              id={FOLD.pages}
              title={result.voice ? "Recording and transcript" : "Answer sheet pages"}
              teaser={
                result.voice
                  ? "The recording, its transcript and the answer key's source files"
                  : `${pages ? `${pages} ${pages === 1 ? "page" : "pages"}` : "The pages"} as uploaded${teacher ? ", next to the answer key's source files" : ""}`
              }
            >
              {isDemo || !teacher ? null : <SourcesPanel submission={result.submission} rubricId={result.rubric.id} />}
              {result.voice ? (
                <VoiceAnswerCard
                  submissionId={result.submission.id}
                  voice={result.voice}
                  mappedQuestions={result.question_evaluations
                    .filter((q) => (q.student_answer ?? "").trim())
                    .map((q) => q.question)
                    .sort((a, b) => a - b)}
                  isDemo={isDemo}
                />
              ) : (
                <SourcePagesViewer result={result} />
              )}
            </Fold>
          )}
          {median !== null ? (
            <Fold
              id={FOLD.cohort}
              title="Compared with your batch"
              teaser={`Other graded students on this test, batch median ${fmtMarks(median)}`}
            >
              <BatchComparison result={result} />
            </Fold>
          ) : null}
        </FoldGroup>

        {teacher ? (
          <FoldGroup title="Teacher Tools" faculty>
            <Fold id={FOLD.review} title="Review and release" teaser={reviewTeaser(release)} faculty>
              <ReviewRelease
                result={result}
                release={release}
                archived={archived}
                version={version}
                onRelease={setRelease}
                onRegraded={() => onReload?.()}
              />
            </Fold>
            <Fold
              id={FOLD.lab}
              title="Study time planner"
              teaser="Change the days left and the weekly hours to see the next five chapters, the projected score and the roadmap"
              faculty
            >
              <RoiLab result={result} />
              <div className="grid grid-cols-1 gap-x-6 gap-y-5 border-t border-line-soft pt-4 lg:grid-cols-2 print:grid-cols-1">
                <ProjectedGain result={result} />
                <PlanLoad result={result} />
              </div>
            </Fold>
            <Fold id={FOLD.teaching} title="Teaching actions" teaser={teachingTeaser(result)} faculty>
              <TeachingActions result={result} />
            </Fold>
            <Fold id={FOLD.reading} title="Reading quality" teaser={readingTeaser(result)} faculty>
              <ReadingQuality result={result} />
            </Fold>
            <Fold id={FOLD.audit} title="Processing and audit" teaser="Run details, model calls, timings and the audit trail" faculty>
              <ProcessingAudit result={result} deliveries={deliveries} />
            </Fold>
          </FoldGroup>
        ) : null}
      </ReportSection>

      <p className="border-t border-line pt-3 text-xs text-fg-muted">
        Marked automatically from the answer sheet and checked against the answer key&apos;s limits and totals. Not
        official NEET scoring.
      </p>

      <PrintFooter text={releaseText(release, result.rubric)} />

      <WhatsAppDialog
        open={whatsAppOpen}
        onClose={() => setWhatsAppOpen(false)}
        submissionIds={[result.submission.id]}
        studentName={result.submission.student_name}
        testName={`${result.rubric.name} ${result.rubric.version}`.trim()}
        onDelivered={(rows) => setSent((prev) => [...rows, ...prev])}
      />
    </div>
  );
}

function selfReportedTime(value: string | null | undefined): string {
  if (!value) return "not supplied";
  return value.includes("T") ? new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(value)) : value.slice(0, 5);
}
