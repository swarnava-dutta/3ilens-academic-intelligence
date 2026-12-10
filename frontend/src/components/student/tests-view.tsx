"use client";

import { ChevronDown, ChevronUp, ClipboardCheck, FileUp, NotebookPen, Plus, Upload } from "lucide-react";
import { useState } from "react";
import { PaperDownload } from "@/components/tests/paper-download";
import { Button, DataTable, ErrorState, LinkButton, PageHeader, Panel, Tag, focusRing, type DataTableColumn } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import { attemptsByTest } from "@/lib/student-api";
import type { AssignedTest, Submission, TestSummary } from "@/lib/types";
import { assignedTag } from "./due-panel";
import { LABELS, accessOf, awaitingRelease, fmtDate, isOpen, marks, sheetStage, STAGE_LABEL, testTitle, todayIst } from "./format";
import { useAssignments, useMe, usePracticeTests, useSheets } from "./use-student";

/** "Paper (PDF)": the printable paper with its answer sheet (never the key). */
function PaperLink({ testId }: { testId: number }) {
  return <PaperDownload testId={testId} />;
}

/** The student's attempt at a test as its graded sheet: score when ready, else where it is. */
function AttemptCell({ sheet }: { sheet: Submission }) {
  const stage = sheetStage(sheet);
  return (
    <div className="min-w-0">
      {awaitingRelease(sheet) ? (
        <Tag>Awaiting release</Tag>
      ) : stage === "ready" ? (
        <p className="whitespace-nowrap text-dense tabular-nums">
          <span className="font-bold text-heading">{marks(sheet.total_score)}</span>
          <span className="text-fg-muted">/{marks(sheet.total_marks)}</span>
        </p>
      ) : (
        <Tag tone={stage === "failed" ? "bad" : stage === "needs_input" ? "warn" : "info"}>{STAGE_LABEL[stage]}</Tag>
      )}
      <p className="mt-0.5 whitespace-nowrap text-xs text-fg-muted">Submitted {fmtDate(sheet.created_at)}</p>
    </div>
  );
}

/**
 * /student/tests (journeys S20, S21, S25): tests assigned to the student or their batch, with due dates
 * and the student's attempt, and the practice tests the student generated. Each can be taken online
 * or downloaded as a printable paper. A submitted test opens its report; practising again means a new
 * test, so the same questions never count twice.
 */
export function StudentTestsView() {
  const me = useMe();
  const [today] = useState(todayIst);
  const [allAssigned, setAllAssigned] = useState(false);
  const [allPractice, setAllPractice] = useState(false);
  const assignments = useAssignments(me);
  const sheets = useSheets(me);
  const attempts = attemptsByTest(sheets.data ?? []);
  for (const sheet of [...(sheets.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    if (sheet.test_id != null) {
      const previous = attempts.get(sheet.test_id);
      if (!previous || previous.created_at < sheet.created_at) attempts.set(sheet.test_id, sheet);
    }
  }
  const practice = usePracticeTests(me, [...attempts.keys()]);

  const assignedColumns: DataTableColumn<AssignedTest>[] = [
    {
      key: "title",
      header: "Assessment",
      cell: (r) => <div className="min-w-0 space-y-1"><p title={r.title} className="line-clamp-2 max-w-[22rem] break-words">{testTitle(r.title, r.test_id)}</p>{r.target === "students" ? <Tag tone="info">Assigned to you</Tag> : null}</div>,
      sortValue: (r) => r.title,
    },
    {
      key: "due",
      header: "Status",
      label: "Status",
      cell: (r) => {
        const status = assignedTag(r, today);
        return <Tag tone={status.tone}>{status.label}</Tag>;
      },
      sortValue: (r) => r.due_date,
    },
    {
      key: "size",
      header: "Length",
      hideBelow: "md",
      cell: (r) => `${plural(r.total, "question")} · ${r.duration_min} min`,
    },
    {
      key: "attempt",
      header: "Your attempt",
      cell: (r) => (
        <div className="min-w-0">
          {r.attempt && !r.attempt.result_withheld ? (
            <p className="whitespace-nowrap text-dense tabular-nums">
              <span className="font-bold text-heading">{r.attempt.score}</span>
              <span className="text-fg-muted">/{r.attempt.max_score}</span>
            </p>
          ) : r.attempt ? (
            <p className="text-dense text-fg-muted">Submitted {fmtDate(r.attempt.submitted_at)}</p>
          ) : (
            <Tag>Not taken yet</Tag>
          )}
          {(r.max_attempts ?? 1) > 1 ? <p className="text-xs text-fg-muted">{r.attempts_used ?? 0} of {r.max_attempts} attempts used</p> : null}
        </div>
      ),
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      label: "Actions",
      stackFull: true,
      className: "max-sm:block max-sm:text-left",
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          {isOpen(r) ? (
            <LinkButton href={routes.student.take(r.test_id, r.assignment_id)} size="sm" variant="primary" className="relative z-10 min-w-[7.25rem] justify-center">
              {accessOf(r) === "in_progress" ? "Resume" : LABELS.startTest}
            </LinkButton>
          ) : null}
          {r.attempt && !r.attempt.result_withheld && r.attempt.submission_id !== null ? (
            <LinkButton href={routes.student.report(r.attempt.submission_id)} size="sm" className="relative z-10 min-w-[7.25rem] justify-center">
              Open report
            </LinkButton>
          ) : null}
          {/* A timed online test's paper opens only once it can no longer be started (no reading before the clock). */}
          {!r.attempt && !isOpen(r) ? <PaperLink testId={r.test_id} /> : null}
        </div>
      ),
    },
  ];

  const practiceColumns: DataTableColumn<TestSummary>[] = [
    {
      key: "title",
      header: "Assessment",
      cell: (t) => {
        const name = testTitle(t.title, t.id);
        return (
          <div className="min-w-0 space-y-1">
            <p title={name} className="line-clamp-2 max-w-[22rem] break-words font-semibold text-heading">{name}</p>
            {t.delivery_format === "paper" ? <Tag>On paper</Tag> : null}
          </div>
        );
      },
      sortValue: (t) => t.title,
    },
    { key: "made", header: "Made", className: "whitespace-nowrap", cell: (t) => fmtDate(t.created_at), sortValue: (t) => t.created_at, hideBelow: "md" },
    { key: "size", header: "Questions", align: "right", hideBelow: "sm", cell: (t) => String(t.total), sortValue: (t) => t.total },
    {
      key: "attempt",
      header: "Your attempt",
      cell: (t) => {
        const sheet = attempts.get(t.id);
        return sheet ? (
          t.delivery_format === "paper" && sheetStage(sheet) !== "ready" ? (
            <Tag tone={awaitingRelease(sheet) ? "neutral" : "info"}>{awaitingRelease(sheet) ? "Awaiting release" : "Being graded"}</Tag>
          ) : (
            <AttemptCell sheet={sheet} />
          )
        ) : (
          <Tag>Not taken yet</Tag>
        );
      },
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      label: "Actions",
      stackFull: true,
      className: "max-sm:block max-sm:text-left",
      cell: (t) => {
        const sheet = attempts.get(t.id);
        return (
          <div className="flex flex-wrap items-center gap-2">
            {sheet && !awaitingRelease(sheet) && (t.delivery_format !== "paper" || sheetStage(sheet) === "ready") ? (
              <LinkButton href={routes.student.report(sheet.id)} size="sm" className="relative z-10 min-w-[7.25rem] justify-center">
                Open report
              </LinkButton>
            ) : !sheet && t.delivery_format !== "paper" ? (
              <LinkButton href={routes.student.take(t.id)} size="sm" variant="primary" className="relative z-10 min-w-[7.25rem] justify-center">
                {LABELS.startTest}
              </LinkButton>
            ) : null}
            {t.delivery_format === "paper" && (!sheet || sheetStage(sheet) !== "ready") ? (
              <LinkButton href={routes.student.testUpload(t.id)} aria-label={`${LABELS.upload}: ${testTitle(t.title, t.id)}`} size="sm" icon={<FileUp className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />} className="relative z-10 min-w-[7.25rem] justify-center">
                {LABELS.upload}
              </LinkButton>
            ) : null}
            <PaperLink testId={t.id} />
          </div>
        );
      },
    },
  ];

  // Tests still to take first (earliest due first), all of them in the preview; then the rest, newest first.
  const due = (r: AssignedTest) => r.due_date ?? "9999";
  const done = (r: AssignedTest) => r.attempt?.submitted_at ?? r.due_date ?? "";
  const openRows = (assignments.data ?? []).filter(isOpen).sort((a, b) => due(a).localeCompare(due(b)));
  const open = openRows.length;
  const assignedRows = assignments.data ? [...openRows, ...assignments.data.filter((r) => !isOpen(r)).sort((a, b) => done(b).localeCompare(done(a)))] : null;
  const assignedPreview = Math.max(4, open);
  const practiceRows = practice.data ? [...practice.data].sort((a, b) => b.created_at.localeCompare(a.created_at)) : null;

  const header = <PageHeader title={LABELS.assessments} description="Assigned assessments and your own practice · official NEET and AIPMT questions." primary={<>
    <LinkButton href={`${routes.student.upload}#upload`} size="lg" icon={<Upload className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />}>{LABELS.upload}</LinkButton>
    <LinkButton href={routes.student.newTest} variant="primary" size="lg" icon={<Plus className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />}>{LABELS.newTest}</LinkButton>
  </>} />;
  const retryAll = () => { void assignments.reload(); void sheets.reload(); void practice.reload(); };
  const failure = (!assignments.data && assignments.error) || (!sheets.data && sheets.error) || (!practice.data && practice.error);
  if (failure) return <div className="space-y-4">{header}<ErrorState what="Could not load your assessments." onRetry={retryAll} retrying={assignments.loading || sheets.loading || practice.loading} detail={errorMessage(failure)} /></div>;

  return (
    <div className="min-w-0 space-y-4">
      {header}

      <Panel
        id="assigned"
        icon={ClipboardCheck}
        title="From your teacher"
        description={
          assignments.data?.length
            ? open ? `${plural(open, "test")} to take, listed first` : "No tests open"
            : "Assessments assigned to your batch or to you."
        }
        flush
      >
        <div id="teacher-assessments" className="min-w-0">
        <DataTable
          columns={assignedColumns}
          rows={allAssigned ? assignedRows : assignedRows?.slice(0, assignedPreview)}
          rowKey={(r) => r.assignment_id}
          caption="Tests from your teacher"
          onSortChange={() => setAllAssigned(true)}
          loading={!assignments.data && assignments.loading}
          error={
            !assignments.data && assignments.error ? (
              <ErrorState
                what="Could not load the tests from your teacher."
                onRetry={() => void assignments.reload()}
                retrying={assignments.loading}
                detail={errorMessage(assignments.error)}
              />
            ) : undefined
          }
          empty={<p className="text-dense text-fg-muted">No test is assigned to you right now.</p>}
        />
        </div>
        {assignedRows && assignedRows.length > assignedPreview ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft px-3 py-2 sm:px-4">
            <p className="text-xs text-fg-muted">{allAssigned ? assignedRows.length : assignedPreview} of {assignedRows.length} assessments</p>
            <Button size="sm" variant="quiet" className="min-h-11" icon={allAssigned ? ChevronUp : ChevronDown} aria-expanded={allAssigned} aria-controls="teacher-assessments" onClick={() => setAllAssigned((value) => !value)}>
              {allAssigned ? "Show fewer" : "View all"}
            </Button>
          </div>
        ) : null}
      </Panel>

      <Panel
        id="practice"
        icon={NotebookPen}
        title="Your practice tests"
        description="Fresh question sets · newest first."
        tone="plan"
        flush
      >
        <div id="practice-assessments" className="min-w-0">
        <DataTable
          columns={practiceColumns}
          rows={allPractice ? practiceRows : practiceRows?.slice(0, 4)}
          rowKey={(t) => t.id}
          caption="Your practice tests"
          onSortChange={() => setAllPractice(true)}
          loading={!practice.data && practice.loading}
          error={
            !practice.data && practice.error ? (
              <ErrorState
                what="Could not load your practice tests."
                onRetry={() => void practice.reload()}
                retrying={practice.loading}
                detail={errorMessage(practice.error)}
              />
            ) : undefined
          }
          empty={
            <p className="text-dense text-fg-muted">
              You have not made a test yet.{" "}
              Choose New practice test above for a chapter from your priorities or a full mock.
            </p>
          }
        />
        </div>
        {practiceRows && practiceRows.length > 4 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft px-3 py-2 sm:px-4">
            <p className="text-xs text-fg-muted">{allPractice ? practiceRows.length : 4} of {practiceRows.length} practice tests</p>
            <Button size="sm" variant="quiet" className="min-h-11" icon={allPractice ? ChevronUp : ChevronDown} aria-expanded={allPractice} aria-controls="practice-assessments" onClick={() => setAllPractice((value) => !value)}>
              {allPractice ? "Show fewer" : "View all"}
            </Button>
          </div>
        ) : null}
        <details className="border-t border-line-soft px-3 sm:px-4">
          <summary className={`min-h-11 cursor-pointer py-3 text-xs font-semibold text-heading ${focusRing}`}>How practice counts</summary>
          <p className="pb-3 text-xs text-fg-muted">To practise again, make a new test: the same questions twice would overstate any change.</p>
        </details>
      </Panel>
    </div>
  );
}
