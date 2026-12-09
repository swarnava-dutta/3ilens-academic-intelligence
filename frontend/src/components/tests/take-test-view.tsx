"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { CalendarClock, CircleCheck, ClipboardCheck, History, ListOrdered, Lock, Scale, Timer } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Breadcrumbs,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LinkButton,
  Notice,
  PageHeader,
  Panel,
  PanelSkeleton,
  Tag,
} from "@/components/ui";
import { useOptionalSession } from "@/components/shell/session-context";
import { errorCode, errorMessage, errorStatus } from "@/lib/api";
import { getActiveAttempt, getMyTest, startAttempt } from "@/lib/attempts-api";
import { MINUS, plural } from "@/lib/format";
import { submitAttemptAs, type AttemptAudience } from "@/lib/gated-api";
import { routes } from "@/lib/routes";
import { getMyAssignments } from "@/lib/student-api";
import { getBatches, getTest, type Answers, type AttemptOut, type TestOut } from "@/lib/tests-api";
import type { AssignedTest, AttemptStart } from "@/lib/types";
import { fmtDate as studentDate } from "@/components/student/format";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { AttemptResult } from "./attempt-result";
import { minutes, sectionsOf } from "./format";
import { SectionPills } from "./section-pills";
import { TestPlayer, type SubmitReason } from "./test-player";
import { useAttempt, useSavedAttempt, type AttemptDraft } from "./use-attempt";

export interface SubmittedAttempt {
  out: AttemptOut;
  /** The locked response set that was scored. */
  answers: Answers;
  usedMs: number;
  timeUp: boolean;
  submittedAt: string;
}

/**
 * /student/tests/{id}/take (and staff trying it at /institute/tests/{id}/take): take a saved test
 * against the clock, then see the released score and answer key. Staff also see worked solutions.
 * The test loads without its key (?for=student); scoring happens on the server. ?assignment={id}
 * ties the attempt to an assignment and its access rules.
 * A student's attempt is filed under their signed-in name (no name field); staff type a name and roll
 * number. Student attempts save on the server, with sessionStorage as a local copy. Staff attempts
 * retain the browser clock. ?action={id} is sent with submission for server-side evidence checks.
 */
export function TakeTestView({ audience = "staff" }: { audience?: AttemptAudience }) {
  const staff = useStaffRoutes();
  const session = useOptionalSession();
  const signedInStudent = audience === "student" && session?.role === "student" ? session : null;
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const assignment = searchParams.get("assignment");
  const assignmentId = assignment && /^\d+$/.test(assignment) && Number(assignment) > 0 ? Number(assignment) : null;
  const action = searchParams.get("action");
  const actionId = signedInStudent && action && /^\d+$/.test(action) && Number(action) > 0 ? Number(action) : null;
  const [actionState, setActionState] = useState<"done" | "pending" | null>(null);
  // A student loads the test through the session-checked route: only their own practice or a test
  // assigned to their batch. Staff trying a test read it without its key.
  const { data: test, error, loading, reload } = useAsync(useCallback(
    () => audience === "student" ? (signedInStudent ? getMyTest(id) : Promise.resolve(null)) : getTest(id, true),
    [id, audience, signedInStudent],
  ));
  // An attempt already running (started on another device or tab), shown before Start.
  const active = useAsync(useCallback(
    () => signedInStudent ? getActiveAttempt(id, assignmentId).catch(() => null) : Promise.resolve(null),
    [signedInStudent, id, assignmentId],
  ));
  const assignments = useAsync(useCallback(() => signedInStudent ? getMyAssignments(signedInStudent) : Promise.resolve([]), [signedInStudent]));
  const batches = useAsync(useCallback(() => signedInStudent ? getBatches() : Promise.resolve([]), [signedInStudent]));
  const assigned = assignments.data?.find((row) => row.assignment_id === assignmentId && String(row.test_id) === id);
  const [starting, setStarting] = useState(false);
  const startPending = useRef(false);
  const submitPending = useRef(false);
  const [startError, setStartError] = useState<{ code: string | null; detail: string } | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

  const who = signedInStudent?.studentKey ?? session?.id ?? "guest";
  const storageKey = `3ilens:attempt:${audience}:${who}:${id}:${assignmentId ?? "open"}`;
  const attempt = useAttempt(storageKey, signedInStudent ? id : null);
  const saved = useSavedAttempt(storageKey);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmittedAttempt | null>(null);

  const { lock, clear, resumeServer } = attempt;
  const submit = useCallback(
    async (reason: SubmitReason, resumed?: AttemptDraft) => {
      if (!test || submitting || submitPending.current) return;
      // A resumed attempt whose answers were already locked is sent as it was locked.
      let locked = resumed?.submitted ? resumed : lock(reason === "time_up");
      if (!locked?.submitted) return;
      const lockedAnswers = locked.submitted;
      submitPending.current = true;
      setSubmitting(true);
      setSubmitError(null);
      try {
        if (signedInStudent && assignmentId !== null && !locked.serverSession) {
          const server = await startAttempt(test.id, { assignment_id: assignmentId, attempt_token: locked.token });
          if (server.attempt_token !== locked.token) {
            resumeServer(server, locked);
            setRestoreNotice("An existing attempt was restored from the server. Check its saved answers before submitting.");
            return;
          }
          locked = { ...locked, token: server.attempt_token, startedAt: server.started_at, deadlineAt: server.deadline_at, serverSession: true };
        }
        const out = await submitAttemptAs(signedInStudent ? "student" : "staff", test.id, {
          assignment_id: assignmentId,
          student_name: signedInStudent ? signedInStudent.name : (locked.name ?? ""),
          roll_no: signedInStudent ? null : locked.roll?.trim() || null,
          answers: lockedAnswers,
          started_at: locked.startedAt,
          attempt_token: locked.token,
          ...(signedInStudent ? { action_id: actionId } : {}),
        });
        setResult({
          out,
          answers: lockedAnswers,
          usedMs: locked.elapsedMs,
          timeUp: locked.timeUp,
          submittedAt: new Date().toISOString(),
        });
        clear();
        window.scrollTo({ top: 0 });
        if (actionId !== null) {
          setActionState(out.action_completed === true ? "done" : out.action_completed === false ? "pending" : null);
        }
      } catch (err) {
        if (signedInStudent && assignmentId !== null && !locked.serverSession && errorCode(err)) {
          setStartError({ code: errorCode(err), detail: errorMessage(err) });
        }
        setSubmitError(errorCode(err) === "attempt_expired"
          ? "Time ran out before your answers reached the server. Your teacher can see the answers saved so far."
          : errorMessage(err));
      } finally {
        setSubmitting(false);
        submitPending.current = false;
      }
    },
    [test, submitting, lock, clear, resumeServer, signedInStudent, assignmentId, actionId, setSubmitError, setResult, setSubmitting, setRestoreNotice, setActionState, setStartError],
  );

  // Where the page sits, on every state: Assessments / <test> / Try online (staff).
  const crumbs = (title?: string) => (
    <Breadcrumbs
      items={
        signedInStudent
          ? [{ label: "Assessments", href: routes.student.tests }, { label: title ?? "Test" }]
          : [{ label: "Assessments", href: staff.tests }, { label: title ?? "Test", href: staff.test(id) }, { label: "Try online" }]
      }
    />
  );

  if (audience === "student" && !signedInStudent) {
    return <Notice tone="warn" title="Only students can take this test here">Ask your teacher. Sign in with your student account to continue.</Notice>;
  }

  if (!test) {
    return (
      <div className="space-y-4">
        {crumbs()}
        {loading ? <PanelSkeleton rows={5} label="Loading the test" /> : errorStatus(error) === 404 ? (
      signedInStudent ? (
        <EmptyState
          title="This test is not available to you."
          body="It is not one of your practice tests and it is not assigned to you or your batch. Check the link with your teacher."
          action={<LinkButton href={routes.student.tests}>Back to Assessments</LinkButton>}
        />
      ) : (
        <EmptyState title="This test does not exist." body="Check the link with your teacher." />
      )
    ) : (
      <ErrorState what="Could not load the test." onRetry={reload} retrying={loading} detail={errorMessage(error)} />
        )}
      </div>
    );
  }

  const back = signedInStudent
    ? { href: routes.student.tests, label: "Back to Assessments" }
    : { href: staff.test(test.id), label: "Back to the test" };
  const reportHref = (submissionId: number) =>
    signedInStudent ? routes.student.report(submissionId) : staff.report(submissionId);

  if (result) {
    return (
      <div className="space-y-4">
        <PageHeader breadcrumbs={crumbs(test.title)} title={test.title} className="[&_h1]:max-w-[38ch] [&_h1]:text-balance" description={result.out.result_withheld && signedInStudent ? "Submitted. Your answers are locked." : "Submitted. Your answers are locked and scored."} />
        {actionState === "done" ? (
          <Notice tone="ok">This test completes the action in your pending actions.</Notice>
        ) : actionState === "pending" ? (
          <Notice tone="warn">
            Fewer than half the questions were answered, so the action stays in your pending actions. Try again when you are ready.
          </Notice>
        ) : null}
        <AttemptResult
          questions={test.questions}
          kind={test.kind}
          pattern={test.pattern}
          attempt={result}
          reportHref={result.out.submission_id ? reportHref(result.out.submission_id) : null}
          back={back}
          audience={audience}
        />
      </div>
    );
  }

  if (signedInStudent && assignment !== null && !assignments.data) {
    return (
      <div className="space-y-4">
        {crumbs(test.title)}
        {assignments.error ? (
          <ErrorState what="Could not check access to this assignment." onRetry={assignments.reload} retrying={assignments.loading} detail={errorMessage(assignments.error)} />
        ) : <PanelSkeleton rows={3} label="Checking access to the assignment" />}
      </div>
    );
  }

  const lead = batches.data?.find((batch) => batch.id === (assigned?.batch_id ?? signedInStudent?.batchId))?.faculty_lead;
  const access = assigned?.access ?? (assigned?.delivery_mode === "offline" ? "offline" : assigned?.attempt ? "submitted" : "open");
  const blocked = signedInStudent && assignment !== null && !assigned
    ? { code: "not_eligible", detail: "This link is not for your account or batch" }
    : signedInStudent && assigned && !["open", "in_progress"].includes(access)
      ? { code: access, detail: "" }
      : startError;
  if (blocked) {
    const reason = accessReason(blocked.code, assigned, blocked.detail);
    return (
      <div className="space-y-4">
        <PageHeader breadcrumbs={crumbs(test.title)} title={test.title} className="[&_h1]:max-w-[38ch] [&_h1]:text-balance" />
        <Panel title={reason} icon={Lock} tone="warn" className="max-w-reading">
          <p className="text-sm text-fg">Ask your teacher{lead ? `, ${lead}` : ""}.</p>
          {assigned?.attempt?.result_withheld ? <p className="mt-2 text-sm text-fg-muted">Awaiting release</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {assigned?.attempt?.submission_id && !assigned.attempt.result_withheld ? <LinkButton href={reportHref(assigned.attempt.submission_id)}>Open report</LinkButton> : null}
            {blocked.code === null ? <Button onClick={() => setStartError(null)}>Try again</Button> : null}
            <LinkButton href={back.href}>{back.label}</LinkButton>
          </div>
        </Panel>
      </div>
    );
  }

  if (attempt.draft) {
    const draft = attempt.draft;
    return (
      <div className="space-y-4">
        <LeaveGuard staff={!signedInStudent} />
        <div>
          <div className="mb-1.5">{crumbs(test.title)}</div>
          <h1 className="max-w-[38ch] text-xl font-bold tracking-[-0.02em] break-words text-balance text-heading">{test.title}</h1>
        </div>
        {restoreNotice ? <Notice tone="info">{restoreNotice}</Notice> : null}
        {draft.timeUp && (submitting || submitError) ? (
          <Notice
            tone={submitError ? "bad" : "info"}
            title={
              submitError ? "Time is up, but your answers were not submitted." : "Time is up. Submitting your answers."
            }
            action={
              submitError ? (
                <Button variant="primary" busy={submitting} onClick={() => submit("time_up")}>
                  Try again
                </Button>
              ) : null
            }
          >
            {submitError ? `${submitError} Your answers are kept on this device.` : "Your answers are locked."}
          </Notice>
        ) : null}
        <TestPlayer
          questions={test.questions}
          attempt={attempt}
          onSubmit={submit}
          submitting={submitting}
          submitError={draft.timeUp ? null : submitError}
          onBackToTest={() => {
            setSubmitError(null);
            if (!attempt.expiredNow()) attempt.unlock();
          }}
        />
      </div>
    );
  }

  return (
    <StartScreen
      test={test}
      saved={saved}
      staff={!signedInStudent}
      studentName={signedInStudent?.name ?? null}
      assigned={assigned}
      active={active.data?.status === "in_progress" ? active.data : null}
      starting={starting}
      back={back}
      crumbs={crumbs(test.title)}
      onStart={(extra) => void begin(extra)}
      onResume={(d) => void begin({}, d)}
      onDiscard={clear}
    />
  );

  async function begin(extra: Pick<AttemptDraft, "name" | "roll">, local?: AttemptDraft) {
    if (startPending.current || !test) return;
    if (!signedInStudent) {
      if (local) {
        attempt.resume(local);
        if (local.submitted) void submit(local.timeUp ? "time_up" : "submitted", local);
      } else attempt.start(test.duration_min * 60_000, extra);
      window.scrollTo({ top: 0 });
      return;
    }
    startPending.current = true;
    setStarting(true);
    setStartError(null);
    try {
      const d = local ?? attempt.prepare((assigned?.duration_min ?? test.duration_min) * 60_000);
      if (d.submitted && !d.serverSession) {
        attempt.resume(d);
        await submit(d.timeUp ? "time_up" : "submitted", d);
        return;
      }
      const server = await startAttempt(test.id, { assignment_id: assignmentId, attempt_token: d.token });
      if (server.status !== "in_progress") {
        setStartError({ code: server.status === "expired" ? "past_due" : "submitted", detail: "" });
        return;
      }
      // Older drafts have never been saved to a server session; keep their answers for review.
      const legacy = !d.serverSession && local && server.attempt_token === d.token && !Object.keys(server.answers).length;
      const resumed = attempt.resumeServer(legacy ? { ...server, answers: d.answers, saved_at: null } : server, d);
      if (legacy) {
        setRestoreNotice("Your older draft was restored from this device. Your answers will now save to the server.");
      } else if (local && resumed.token === local.token && JSON.stringify(resumed.answers) !== JSON.stringify(server.answers)) {
        setRestoreNotice("Your unsaved answers from this device were kept. They will save to the server when the connection is available.");
      } else if (local && JSON.stringify(local.answers) !== JSON.stringify(server.answers)) {
        setRestoreNotice("Saved answers from the server replaced this device's draft. Check your answers before submitting.");
      } else if (server.attempt_token !== d.token) {
        setRestoreNotice("Your attempt and saved answers were restored from the server.");
      }
      if (d.submitted && resumed.token === d.token) await submit(d.timeUp ? "time_up" : "submitted", { ...resumed, submitted: d.submitted, timeUp: d.timeUp });
      window.scrollTo({ top: 0 });
    } catch (err) {
      setStartError({ code: errorCode(err), detail: errorMessage(err) });
    } finally {
      startPending.current = false;
      setStarting(false);
    }
  }
}

function accessReason(code: string | null, assignment: AssignedTest | undefined, fallback: string): string {
  switch (code) {
    case "not_eligible": return "This link is not for your account or batch";
    case "past_due": return assignment ? `This test closed on ${studentDate(assignment.due_date)}` : "This test has closed";
    case "no_attempts_left": return "No attempts left";
    case "offline":
    case "offline_assignment": return "This test is on paper in class";
    case "unknown_assignment": return "This assignment could not be found";
    case "students_only": return "Only students can take this test here";
    case "submitted": return assignment?.attempt?.result_withheld ? "Awaiting release" : "This test has been submitted";
    default: return fallback || "This test cannot be started";
  }
}

function StartScreen({
  test,
  saved,
  staff,
  studentName,
  back,
  crumbs,
  onStart,
  onResume,
  onDiscard,
  assigned,
  active,
  starting,
}: {
  test: TestOut;
  saved: AttemptDraft | null;
  /** The attempt in progress on the server (any device), when there is no draft on this device. */
  active?: AttemptStart | null;
  staff: boolean;
  studentName: string | null;
  back: { href: string; label: string };
  crumbs: ReactNode;
  onStart: (extra: Pick<AttemptDraft, "name" | "roll">) => void;
  onResume: (d: AttemptDraft) => void;
  onDiscard: () => void;
  assigned?: AssignedTest;
  starting: boolean;
}) {
  const [name, setName] = useState("");
  const [roll, setRoll] = useState("");
  const [nameMissing, setNameMissing] = useState(false);
  const sections = sectionsOf(test.questions);
  const empty = test.questions.length === 0;

  function start(e: FormEvent) {
    e.preventDefault();
    if (staff && !name.trim()) {
      setNameMissing(true);
      return;
    }
    onStart(staff ? { name: name.trim(), roll: roll.trim() } : {});
  }

  const allowed = assigned?.duration_min ?? test.duration_min;
  const glance: { label: string; value: string | number; caption: string; icon: typeof Timer }[] = [
    { label: "Questions", value: test.questions.length, caption: plural(sections.length, "section"), icon: ListOrdered },
    { label: "Time Allowed", value: minutes(allowed), caption: "From Start", icon: Timer },
    { label: "Marking", value: `+4 · ${MINUS}1 · 0`, caption: "Correct · wrong · blank", icon: Scale },
  ];
  const rules = [
    "The timer starts when you press Start test. When time runs out, the test is submitted by itself.",
    "Pick one option for each question. Answers save as you pick them, and you can go back to any question.",
    "Mark a question for review to come back to it. A marked question that has an answer is scored.",
    staff ? "If the page closes, open the test again on this device and press Resume." : "If the page closes, open the test again on any device and press Resume.",
  ];

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        breadcrumbs={crumbs}
        title={test.title}
        description={sections.map(([name]) => name).join(" · ")}
        className="[&_h1]:max-w-[60ch] [&_h1]:text-balance"
      />

      <div className="w-full max-w-3xl space-y-4">
        {empty ? (
          <Panel title="Before You Start" icon={ClipboardCheck}>
            <EmptyState
              title="This test has no questions to show."
              body="Its questions are no longer in the question bank. Ask your teacher for another test."
              action={
                <LinkButton href={back.href} variant="secondary">
                  {back.label}
                </LinkButton>
              }
            />
          </Panel>
        ) : (
          <>
            {saved ? (
              <Panel
                title={
                  saved.submitted ? "Submission Pending" : "Attempt in Progress"
                }
                icon={History}
                tone="info"
                className="[&_h3]:max-w-[38ch] [&_h3]:text-balance"
              >
                <p className="text-sm text-fg">
                  <span className="font-semibold text-heading">{Object.values(saved.answers).filter((a) => a.length).length} of {test.questions.length} answered.</span>{" "}
                  {saved.submitted
                    ? "Your answers are locked. Submit them again to record them."
                    : "The clock kept running while the test was closed."}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="primary" busy={starting} disabled={starting} onClick={() => onResume(saved)}>
                    {saved.submitted ? "Resume and submit" : "Resume test"}
                  </Button>
                  {saved.submitted || (!staff && saved.serverSession) ? null : (
                    <Button variant="quiet" disabled={starting} onClick={onDiscard}>
                      Discard this attempt
                    </Button>
                  )}
                </div>
              </Panel>
            ) : active ? (
              <Panel title="Attempt in Progress" icon={History} tone="info">
                <p className="text-sm text-fg">
                  <span className="font-semibold text-heading">
                    {Object.values(active.answers).filter((a) => a.length).length} of {test.questions.length} answered and
                    saved{active.saved_at ? ` at ${new Date(active.saved_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}.
                  </span>
                  {" "}The clock kept running: the attempt closes at{" "}
                  {new Date(active.deadline_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="primary" busy={starting} disabled={starting} onClick={() => onStart({})}>
                    Resume test
                  </Button>
                </div>
              </Panel>
            ) : null}

            <Panel title="Before You Start" icon={ClipboardCheck}>
              <div className="space-y-4">
                <dl className="grid grid-cols-2 gap-2 min-[701px]:grid-cols-3">
                  {glance.map((g) => (
                    <div key={g.label} className="flex min-w-0 items-center gap-2 rounded-panel border border-accent-50 bg-kpi px-2.5 py-2.5 last:col-span-2 min-[701px]:px-3 min-[701px]:last:col-span-1">
                      <g.icon className="size-5 shrink-0 text-kpi-icon min-[701px]:size-6" strokeWidth={1.75} aria-hidden />
                      <div className="min-w-0">
                        <dt className="whitespace-nowrap text-xs font-bold text-heading">{g.label}</dt>
                        <dd className={cn("whitespace-nowrap leading-tight font-extrabold tracking-[-0.03em] text-heading tabular-nums", g.label === "Time Allowed" && String(g.value).length > 8 ? "text-lg min-[701px]:text-2xl" : "text-2xl")}>{g.value}</dd>
                        <dd className="text-xs text-fg-muted">{g.caption}</dd>
                      </div>
                    </div>
                  ))}
                </dl>

                {assigned ? (
                  <div className="space-y-1.5">
                    <p className="flex flex-wrap gap-2 [&>span]:min-w-0 [&>span]:max-w-full [&>span]:truncate">
                      <Tag tone="info" icon={CalendarClock}>Due {studentDate(assigned.due_date)}</Tag>
                      <Tag>{(assigned.max_attempts ?? 1) === 1 ? "1 attempt" : `${Math.max(0, (assigned.max_attempts ?? 1) - (assigned.attempts_used ?? 0))} of ${assigned.max_attempts} left`}</Tag>
                      {assigned.deadline_at ? <Tag tone="warn" title={`Attempt closes ${new Date(assigned.deadline_at).toLocaleString("en-GB")}`}>Closes {new Date(assigned.deadline_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Tag> : null}
                    </p>
                    <p className="text-dense text-fg-muted">{assigned.result_visibility === "after_release" ? "Your teacher releases your result after checking" : "You see your score as soon as you submit"}</p>
                  </div>
                ) : null}

                <div>
                  <h4 className="mb-1.5 text-xs font-bold text-heading">Sections</h4>
                  <SectionPills sections={sections} />
                </div>

                <div>
                  <h4 className="mb-1.5 text-xs font-bold text-heading">Rules</h4>
                  <ul className="space-y-1.5 text-sm text-fg">
                    {rules.map((rule) => (
                      <li key={rule} className="flex gap-2">
                        <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok-500" strokeWidth={2} aria-hidden />
                        <span className="min-w-0">{rule}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <form onSubmit={start} noValidate className="grid gap-4 border-t border-line-soft pt-4 sm:grid-cols-2">
                  {staff ? (
                    <>
                      <Field
                        label="Name"
                        required
                        error={nameMissing && !name.trim() ? "Enter a name so the attempt can be found later." : undefined}
                      >
                        <Input value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
                      </Field>
                      <Field label="Roll number" optional helper="As printed on the admit card.">
                        <Input value={roll} onChange={(e) => setRoll(e.target.value)} />
                      </Field>
                    </>
                  ) : (
                    <p className="text-sm text-fg sm:col-span-2">
                      Your answers are saved under <span className="font-semibold text-heading">{studentName}</span>, the account you are
                      signed in with.
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                    {saved || active ? null : (
                      <Button type="submit" variant="primary" size="lg" busy={starting} disabled={starting}>
                        {assigned?.access === "in_progress" ? "Resume" : "Start test"}
                      </Button>
                    )}
                    <LinkButton href={back.href} variant="quiet">
                      {back.label}
                    </LinkButton>
                  </div>
                </form>
              </div>
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * While a test is running, a link elsewhere in the app (the rail, a breadcrumb) asks before it
 * leaves: the attempt is kept for Resume, but the clock does not stop. Closing the tab is covered
 * by useAttempt's beforeunload. New-tab clicks, downloads and links within this page pass through.
 */
function LeaveGuard({ staff }: { staff: boolean }) {
  const router = useRouter();
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      // Capture phase on document runs before React's handlers, so the Link never navigates.
      e.preventDefault();
      e.stopPropagation();
      setHref(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return (
    <ConfirmDialog
      open={href !== null}
      onClose={() => setHref(null)}
      title="Leave the test?"
      body={
        staff
          ? "Your answers are kept on this device and the timer keeps running. Open the test again here and press Resume to carry on."
        : "Your answers are saved and the timer keeps running. Open the test again from Assessments, on any device, and press Resume to carry on before time runs out."
      }
      cancelLabel="Stay on the test"
      confirmLabel="Leave test"
      onConfirm={() => {
        const next = href;
        setHref(null);
        if (next) router.push(next);
      }}
    />
  );
}
