"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { BadgeCheck, Check, Download, FileCheck2, FilePen, KeyRound, Layers, ListOrdered, MonitorPlay, Send, Timer, Users } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/shell/session-context";
import {
  Breadcrumbs,
  Button,
  DataTable,
  Donut,
  EmptyState,
  ErrorState,
  KpiBand,
  LinkButton,
  Notice,
  PageHeader,
  Panel,
  PanelSkeleton,
  Tag,
  Toast,
  buttonClass,
  link,
  nameLink,
  tapTarget,
  type DataTableColumn,
  type ToastMessage,
} from "@/components/ui";
import { errorMessage, errorStatus } from "@/lib/api";
import { isPartialAttempt } from "@/lib/attempt-scope";
import { MINUS, plural } from "@/lib/format";
import { getTestWithKey } from "@/lib/gated-api";
import { approveTest } from "@/lib/tests-admin-api";
import {
  getAssignments,
  getAttempts,
  getTest,
  keyPdfUrl,
  paperPdfUrl,
  type AssignmentOut,
  type AttemptRow,
  type TestOut,
} from "@/lib/tests-api";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import {
  OBJECTIVE_LABEL,
  assignmentTargetLabel,
  assignmentTargetTitle,
  fmtDate,
  letter,
  minutes,
  optionSlots,
  objectiveOf,
  pyqLabel,
  sectionsOf,
  signed,
} from "./format";
import { AssignPanel } from "./assign-panel";
import { MathText } from "./math-text";
import { PrintedSheets } from "./printed-sheets";
import { QuestionStem } from "./question-view";
import { SubjectDot, subjectColor } from "./section-pills";

type Loaded<T> = { data: T | null; error: unknown; loading: boolean; reload: () => Promise<void> };

/**
 * /institute/tests/{id}: one saved test. The paper is fixed (its questions and key cannot change), so
 * it can be printed with its key, graded on Intake from printed copies, assigned to a batch or students with a due
 * date for the online test, and checked question by question with the key. Attempts link to reports.
 */
export function TestDetailView() {
  const staff = useStaffRoutes();
  const { id } = useParams<{ id: string }>();
  const user = useSession();
  const test = useAsync(useCallback(() => getTest(id), [id]));
  const assignments = useAsync(useCallback(() => getAssignments(id), [id]));
  const attempts = useAsync(useCallback(() => getAttempts(id), [id]));
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [reviewedTestId, setReviewedTestId] = useState<number | null>(null);
  const markReviewed = useCallback((testId: number) => setReviewedTestId(testId), []);
  const hasAssignments = Boolean(assignments.data?.length);
  const reloadAssignments = assignments.reload;
  const reloadAttempts = attempts.reload;

  useEffect(() => {
    if (!hasAssignments) return;
    let refreshing = false;
    const timer = setInterval(() => {
      if (refreshing) return;
      refreshing = true;
      void reloadAssignments().then(reloadAttempts).finally(() => { refreshing = false; });
    }, 15_000);
    return () => clearInterval(timer);
  }, [hasAssignments, reloadAssignments, reloadAttempts]);

  async function approve() {
    if (!test.data || approving || reviewedTestId !== test.data.id || !user.name.trim()) return;
    setApproving(true);
    setApproveError(null);
    try {
      const approved = await approveTest(test.data.id, user.name);
      test.setData((prev) => prev ? { ...prev, status: approved.status, approved_by: approved.approved_by,
        approved_at: approved.approved_at, content_version: approved.content_version } : prev);
      setToast({ kind: "success", message: "Test approved. Its questions and key are locked and it can now be assigned." });
    } catch (err) {
      setApproveError(errorMessage(err));
    } finally {
      setApproving(false);
    }
  }
  const crumbs = (title: string) => (
    <Breadcrumbs items={[{ label: "Assessment planning", href: staff.tests }, { label: title }]} />
  );

  if (!test.data) {
    return (
      <div className="space-y-4">
        {crumbs("Test")}
        {test.loading ? (
          <PanelSkeleton rows={5} label="Loading the test" />
        ) : errorStatus(test.error) === 404 ? (
          <EmptyState
            title="This test does not exist."
            body="Check the link, or pick a test from the list."
            action={<LinkButton href={staff.tests}>All tests</LinkButton>}
          />
        ) : (
          <ErrorState
            what="Could not load the test."
            onRetry={test.reload}
            retrying={test.loading}
            detail={errorMessage(test.error)}
          />
        )}
      </div>
    );
  }

  const t = test.data;
  const reviewed = reviewedTestId === t.id;
  const code = t.id < 1000 ? `Paper code ${t.id}` : `Test ${t.id}`;
  // The chapter scope the draw covers: named when it is a few chapters, counted otherwise.
  const chapterNames = [...new Set(t.questions.map((q) => q.chapter).filter(Boolean))];
  const scope = chapterNames.length === 0 ? "" : chapterNames.length <= 3
    ? ` · Chapters: ${chapterNames.join(", ")}`
    : ` · ${plural(chapterNames.length, "chapter")} across ${Object.keys(t.blueprint).join(", ")}`;
  const sections = sectionsOf(t.questions);
  const assigned = assignments.data ?? null;
  const submitted = attempts.data?.length ?? 0;
  const approved = t.status === "approved";
  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        breadcrumbs={crumbs(t.title)}
        title={t.title}
        className="[&_h1]:max-w-[34ch] [&_h1]:text-balance [&_h1]:[overflow-wrap:anywhere]"
        description={`${OBJECTIVE_LABEL[objectiveOf(t)]} · ${code} · Saved ${fmtDate(t.created_at)}${scope}`}
        controls={
          approved ? (
            <Tag tone="ok" icon={BadgeCheck}>Approved</Tag>
          ) : (
            <Tag tone="warn" icon={FilePen}>Draft</Tag>
          )
        }
      />

      <KpiBand
        label="Paper summary"
        intro={{ title: "Paper summary", description: `${OBJECTIVE_LABEL[objectiveOf(t)]} · ${minutes(t.duration_min)}`, note: user.exam }}
        items={[
          { label: "Questions", value: t.total, caption: OBJECTIVE_LABEL[objectiveOf(t)], icon: ListOrdered },
          { label: "Duration", value: minutes(t.duration_min), caption: `Marking +4 · ${MINUS}1 · 0`, icon: Timer },
          {
            label: "Sections",
            value: sections.length,
            caption: sections.length && sections.every(([, indices]) => indices.length === sections[0][1].length)
              ? `${sections[0][1].length} questions each`
              : "See Sections",
            icon: Layers,
          },
          {
            label: "Assignments",
            value: assigned ? assigned.length : "—",
            caption: !assigned ? (assignments.loading ? "Loading" : "Not available") : assigned.length ? plural(submitted, "online attempt") : approved ? "Not assigned yet" : "Approve to assign",
            captionTone: assigned && !assigned.length && !approved ? "warn" : "neutral",
            icon: Send,
          },
        ]}
      />

      {approved ? (
        <Notice tone="ok">
          Approved by {t.approved_by ?? "staff"}{t.approved_at ? ` on ${fmtDate(t.approved_at)}` : ""}.
          {" "}Questions and key are locked{t.content_version ? <> (version <span className="font-mono [overflow-wrap:anywhere]">{t.content_version}</span>)</> : null}.
        </Notice>
      ) : (
        <Notice tone="warn" title="Review paper and key"
          action={<Button variant="primary" icon={Check} busy={approving} disabled={!reviewed || !user.name.trim()} onClick={approve}>Approve and lock paper</Button>}>
          {!reviewed ? <p>Show the paper and answer key below before approving.</p> : <p>Approval records {user.name} as the reviewer and locks this version for assignment.</p>}
          {approveError ? <p role="alert" className="mt-1 text-danger">Could not approve the test. {approveError}</p> : null}
        </Notice>
      )}

      <div className="grid min-w-0 gap-4 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(260px,30%)] min-[1101px]:items-start">
        <AssignPanel
          test={t}
          state={assignments}
          onAssigned={(a, updated) => {
            assignments.setData((prev) => [...(prev ?? []).filter((x) => x.id !== a.id), a]);
            void assignments.reload();
            setToast({ kind: "success", message: `${updated ? "Updated the assignment for" : "Assigned to"} ${a.target === "students" ? plural(a.student_emails?.length ?? 0, "student", "students") : assignmentTargetLabel(a)}, due ${fmtDate(a.due_date)}.` });
          }}
          onToast={setToast}
        />
        <div className="grid min-w-0 gap-4 min-[701px]:max-[1100px]:grid-cols-2 min-[701px]:max-[1100px]:items-start">
          <SectionsPanel test={t} />
          <PaperPanel test={t} />
        </div>
      </div>

      <AttemptsPanel state={attempts} assignments={assignments.data ?? []} />

      <KeyPreview key={`key-${t.id}`} test={t} onReviewed={markReviewed} />

      <PrintedSheets key={`sheets-${t.id}`} test={t} assignments={assignments.data} onToast={setToast} onCountsChanged={assignments.reload} />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

/** The paper's make-up by section, in subject colours. */
function SectionsPanel({ test }: { test: TestOut }) {
  const sections = sectionsOf(test.questions);
  return (
    <Panel title="Sections" icon={Layers} description={`${plural(test.questions.length, "question")} · ${plural(sections.length, "section")}`}>
      {sections.length ? (
        <Donut
          label="Questions by section"
          size={120}
          legend
          centre={{ value: test.questions.length, label: "Questions" }}
          segments={sections.map(([name, idx]) => ({ label: name, value: idx.length, color: subjectColor(name) }))}
        />
      ) : (
        <p className="text-dense text-fg-muted">No questions to show.</p>
      )}
    </Panel>
  );
}

/** Downloads for a sitting on paper, the way to grade those sheets, and the online test to try. */
function PaperPanel({ test, className }: { test: TestOut; className?: string }) {
  const staff = useStaffRoutes();
  return (
    <Panel
      title="Question Paper"
      icon={Download}
      tone="info"
      description="Print the paper and answer sheet · keep the key private."
      className={className}
    >
      <div className="flex flex-col gap-2">
        <a href={paperPdfUrl(test.id)} download title="Question paper with answer sheet (PDF)" className={cn(buttonClass("secondary"), "min-w-0 max-w-full justify-start")}>
          <Download className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0 truncate">Paper & answer sheet (PDF)</span>
        </a>
        <a href={keyPdfUrl(test.id)} download className={cn(buttonClass("secondary"), "justify-start")}>
          <KeyRound className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          Answer key (PDF)
        </a>
        <a href="#printed-sheets" className={cn(buttonClass("secondary"), "justify-start")}>
          <FileCheck2 className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          Grade printed copies
        </a>
      </div>
      <p className="mt-3 border-t border-line-soft pt-2 text-dense">
        <Link href={staff.take(test.id)} className={cn(link, tapTarget, "gap-1.5")}>
          <MonitorPlay className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          Try the online test
        </Link>
      </p>
    </Panel>
  );
}

function AttemptsPanel({ state, assignments }: { state: Loaded<AttemptRow[]>; assignments: AssignmentOut[] }) {
  const staff = useStaffRoutes();
  const targetOf = new Map(assignments.map((a) => [a.id, assignmentTargetLabel(a)]));
  const targetTitleOf = new Map(assignments.map((a) => [a.id, assignmentTargetTitle(a)]));
  const rows = state.data ?? [];
  // Incomplete attempts (under half answered) are listed but left out of the average.
  const partial = (r: AttemptRow) => isPartialAttempt(r.correct + r.wrong, r.correct + r.wrong + r.blank);
  const counted = rows.filter((r) => !partial(r));
  const incomplete = rows.length - counted.length;
  const avg = counted.length ? Math.round(counted.reduce((s, r) => s + r.score, 0) / counted.length) : null;
  const columns: DataTableColumn<AttemptRow>[] = [
    {
      key: "student",
      header: "Student",
      cell: (r) =>
        r.submission_id ? (
          <Link href={staff.report(r.submission_id)} className={cn(nameLink, "[overflow-wrap:anywhere]")}>
            {r.student_name}
          </Link>
        ) : (
          <span className="font-medium text-heading [overflow-wrap:anywhere]">{r.student_name}</span>
        ),
      sortValue: (r) => r.student_name,
    },
    { key: "roll", header: "Roll number", hideBelow: "md", cell: (r) => r.roll_no ?? "Not given" },
    {
      key: "target",
      header: "Assigned to",
      cell: (r) => (r.assignment_id ? <Tag tone="info" className="min-w-0 max-w-full" title={targetTitleOf.get(r.assignment_id) ?? "Assigned"}><span className="min-w-0 truncate">{targetOf.get(r.assignment_id) ?? "Assigned"}</span></Tag> : <span className="text-fg-muted">Not assigned</span>),
    },
    {
      key: "score",
      header: "Score",
      align: "right",
      cell: (r) => (
        <span className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <span className="whitespace-nowrap tabular-nums"><span className="font-semibold text-heading">{signed(r.score)}</span><span className="text-fg-muted">/{r.max_score}</span></span>
          {partial(r) ? <Tag tone="warn" className="min-w-0 max-w-full" title={`Incomplete · ${r.correct + r.wrong} of ${r.correct + r.wrong + r.blank} answered`}><span className="min-w-0 truncate">Incomplete · {r.correct + r.wrong} of {r.correct + r.wrong + r.blank} answered</span></Tag> : null}
        </span>
      ),
      sortValue: (r) => r.score,
    },
    {
      key: "submitted",
      header: "Submitted",
      align: "right",
      hideBelow: "sm",
      cell: (r) => <span className="whitespace-nowrap tabular-nums">{fmtDate(r.submitted_at)}</span>,
      sortValue: (r) => r.submitted_at,
    },
  ];

  return (
    <Panel
      title="Attempts"
      icon={Users}
      description={
        rows.length
          ? `${plural(rows.length, "online attempt")}${avg !== null ? ` · average ${signed(avg)} of ${counted[0].max_score}` : ""}${incomplete ? ` · ${plural(incomplete, "incomplete attempt")} left out of the average` : ""} · each opens its report`
          : undefined
      }
      flush
    >
      <DataTable
        caption="Online attempts, newest first"
        columns={columns}
        rows={state.data}
        rowKey={(r) => r.id}
        defaultSort={{ key: "submitted", dir: "desc" }}
        loading={!state.data && state.loading}
        error={
          !state.data && !state.loading ? (
            <ErrorState
              what="Could not load the attempts."
              onRetry={state.reload}
              retrying={state.loading}
              detail={errorMessage(state.error)}
            />
          ) : undefined
        }
        empty={
          <EmptyState
            title="No online attempts yet."
            body="Share the link above with the batch or students for an online sitting. Upload printed copies below or grade them on Intake; their reports also show in Students."
          />
        }
      />
    </Panel>
  );
}

const PREVIEW_PAGE = 20;

/** The paper with its key, question by question (staff only: the key comes through the gated route). */
function KeyPreview({ test, onReviewed }: { test: TestOut; onReviewed: (testId: number) => void }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(PREVIEW_PAGE);
  const keyed = useAsync(useCallback(() => (open ? getTestWithKey(test.id) : Promise.resolve(null)), [open, test.id]));
  const key = keyed.data?.answer_key ?? null;
  const notes = keyed.data?.solutions ?? {};
  const questions = test.questions.slice(0, limit);

  useEffect(() => { if (key) onReviewed(test.id); }, [key, onReviewed, test.id]);

  return (
    <Panel
      title="Paper & Answer Key"
      icon={KeyRound}
      description="Check both before you assign the test · question text was transcribed automatically from the printed papers; the key is the official one."
      action={
        open ? null : (
          <Button onClick={() => setOpen(true)} disabled={!test.questions.length}>
            Show the questions
          </Button>
        )
      }
    >
      {!test.questions.length ? (
        <EmptyState
          title="This test has no questions to show."
          body="Its questions are no longer in the question bank."
        />
      ) : !open ? (
        <p className="text-sm text-fg-muted">
          {plural(test.total, "question")}, each an official past-paper question (PYQ) with its paper and number.
        </p>
      ) : !keyed.data && keyed.loading ? (
        <PanelSkeleton rows={4} label="Loading the answer key" />
      ) : !key ? (
        <ErrorState
          what="Could not load the answer key."
          onRetry={keyed.reload}
          retrying={keyed.loading}
          detail={errorMessage(keyed.error)}
        />
      ) : (
        <>
          <ol className="divide-y divide-border-soft">
            {questions.map((q, i) => {
              const k = key[q.qid] ?? [];
              const note = notes[q.qid]?.note;
              return (
                <li key={q.qid} className="py-3 first:pt-0">
                  <p className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-fg-muted">
                    <span className="font-semibold text-heading">Question {i + 1}</span>
                    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5" title={`${q.section}${q.chapter ? ` · ${q.chapter}` : ""}`}>
                      <SubjectDot section={q.section} />
                      <span className="min-w-0 truncate">{q.section}{q.chapter ? ` · ${q.chapter}` : ""}</span>
                    </span>
                    <span className="min-w-0 [overflow-wrap:anywhere]">· {pyqLabel(q)}</span>
                  </p>
                  <QuestionStem q={q} number={i + 1} className="mt-1 text-sm" />
                  <p className="mt-1 flex max-w-3xl flex-wrap gap-x-4 gap-y-1 text-dense text-fg">
                    {optionSlots(q).map((text, j) => (
                      <span key={j} className={cn(k.includes(letter(j)) && "font-semibold text-success")}>
                        ({letter(j)}) {text.trim() ? <MathText text={text} /> : "as printed"}
                      </span>
                    ))}
                  </p>
                  <p className="mt-1.5 flex min-w-0 flex-wrap items-center gap-2 text-dense">
                    {k.length ? (
                      <Tag tone="ok" icon={KeyRound}>Key: {k.join(" or ")}</Tag>
                    ) : (
                      <Tag tone="neutral" className="min-w-0 max-w-full" title="Dropped from the official paper: +4 to everyone"><span className="min-w-0 truncate">Dropped question · +4 to everyone</span></Tag>
                    )}
                    {note ? (
                      <span className="text-warning">
                        Note: <MathText text={note} />
                      </span>
                    ) : null}
                  </p>
                </li>
              );
            })}
          </ol>
          {test.questions.length > limit ? (
            <div className="mt-3 border-t border-border-soft pt-3">
              <Button onClick={() => setLimit((n) => n + PREVIEW_PAGE)}>
                Show {Math.min(PREVIEW_PAGE, test.questions.length - limit)} more of {test.questions.length - limit}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}
