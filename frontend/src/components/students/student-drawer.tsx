"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import {
  BookOpen,
  ChartLine,
  ChevronRight,
  FileDown,
  FileText,
  Info,
  Lightbulb,
  ListChecks,
  ListTodo,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  PenLine,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { BarList, LineChart } from "@/components/charts";
import { Modal, Notice } from "@/components/report/dialog";
import { PendingActions } from "@/components/report/pending-actions";
import { WhatsAppDialog } from "@/components/report/whatsapp-dialog";
import { menuItem, Popover } from "@/components/shared/popover";
import { UrgencyBadge } from "@/components/shared/urgency-badge";
import { ErrorState } from "@/components/ui/states";
import { btn, focusRing, iconBtn, link, tag, type Tone } from "@/components/ui/styles";
import { errorMessage, getInterventions, getStudentHistory, reportPdfUrl } from "@/lib/api";
import { plural } from "@/lib/format";
import { isPartialCounts } from "@/lib/attempt-scope";
import type { HistoryEntry, InterventionRecord, RosterRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { OutcomeChip } from "./bits";
import {
  fmtDay,
  fmtDelta,
  fmtMarks,
  KIND_LABELS,
  looksLikeFileName,
  marksWord,
  pct0,
  previousKind,
  reportHref,
  shortOf,
  shortTest,
  SMALL_TEST_QUESTIONS,
  subjectColor,
  testLabel,
  WEAK_MASTERY,
} from "./format";
import type { LogTarget } from "./log-action-dialog";

const EFFECT_CAVEAT =
  "Observational: students and chapters were not randomised, so a change after an action is a sign, not proof that the action caused it.";
const PRIORITY_TONE: Record<string, Tone> = { high: "bad", medium: "warn", low: "neutral" };
const PRIORITY_WORD: Record<string, string> = { high: "High", medium: "Medium", low: "Low" };
/** Weak chapters listed before "Show all". */
const WEAK_SHOWN = 5;
const VERDICT_TEXT = {
  guessing: "Wrong answers are costing marks",
  skipping: "Skipping is holding the score back",
  ok: "Attempt strategy is working",
} as const;

type Load<T> = { key: string; data: T } | { key: string; error: string };

/** A drawer block titled like a panel: an icon, a short Title Case heading and a hairline above. */
function Section({ title, icon: Icon, aside, children }: { title: string; icon?: LucideIcon; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-border-soft pt-4">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="flex items-center gap-2 text-base font-bold tracking-[-0.02em] text-heading">
          {Icon ? <Icon className="size-[18px] shrink-0 self-center text-kpi-icon" strokeWidth={1.75} aria-hidden /> : null}
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Loading({ what }: { what: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-fg-muted" role="status">
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden /> Loading {what}
    </p>
  );
}

/** A small KPI card (the summary band's card look): label, figure and an optional caption. */
function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-panel border border-accent-50 bg-kpi px-2 py-1.5 text-center">
      <dt className="text-xs font-bold text-heading">{label}</dt>
      <dd className="text-lg font-extrabold tracking-[-0.03em] tabular-nums text-heading">{value}</dd>
      {sub ? <dd className="text-xs tabular-nums text-fg-muted">{sub}</dd> : null}
    </div>
  );
}

/** Unique, short x labels for the trend chart: the upload day ("3 Nov"), a second paper on the same
 * day "3 Nov (2)". The paper names are in the list under the chart. */
function chartLabels(papers: HistoryEntry[]): string[] {
  const seen = new Map<string, number>();
  return papers.map((p) => {
    const base = fmtDay(p.date);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });
}

/** A status reason that lists every chapter ("32 topics below 40%: A (0%), B (37.5%), ...") is cut to
 * the first three plus a count; the full sentence stays in the tooltip. */
function clipReason(text: string): string {
  const colon = text.indexOf(": ");
  if (colon < 0 || text.length < 180) return text;
  const head = text.slice(0, colon + 2);
  const rest = text.slice(colon + 2);
  const dash = rest.lastIndexOf(" - ");
  const list = dash >= 0 ? rest.slice(0, dash) : rest.replace(/\.$/, "");
  const tail = dash >= 0 ? `; ${rest.slice(dash + 3)}` : ".";
  const items = list.split("), ").map((item, i, all) => (i < all.length - 1 ? `${item})` : item));
  if (items.length <= 4) return text;
  return `${head}${items.slice(0, 3).join(", ")} and ${items.length - 3} more${tail}`;
}

function ScoreTrend({
  row,
  history,
  scoped,
  onRetry,
}: {
  row: RosterRow;
  history: Load<HistoryEntry[]> | null;
  scoped: boolean;
  onRetry: () => void;
}) {
  const staff = useStaffRoutes();
  if (!history) return <Loading what="the trend" />;
  if ("error" in history) return <ErrorState what="Could not load the score trend." onRetry={onRetry} detail={history.error} />;
  const incomplete = history.data.filter((h) => isPartialCounts(h.outcome_counts));
  const all = history.data.filter((h) => h.input_kind !== "voice" && !isPartialCounts(h.outcome_counts));
  // The chart ends at the row's latest paper, so it never disagrees with the row; papers after it
  // (outside a batch / test filter) are named below instead of plotted.
  // A graded oral answer can be the latest sheet (an oral test filter): the papers sat before it.
  const latestAt = row.latest?.date ?? null;
  const found = all.findIndex((h) => h.submission_id === row.latest?.submission_id);
  const end = found >= 0 ? found + 1 : latestAt !== null ? all.filter((h) => h.date < latestAt).length : all.length;
  const listed = all.slice(0, end);
  const anchor = listed.find((h) => h.submission_id === row.latest?.submission_id) ?? listed.at(-1);
  const subjects = (h: HistoryEntry) => [...h.subjects].map((s) => s.trim().toLowerCase()).sort().join("|");
  const papers = anchor ? listed.filter((h) => h.total_marks === anchor.total_marks && subjects(h) === subjects(anchor) && (
    h.submission_id === anchor.submission_id || (h.rubric_id != null && h.rubric_id === anchor.rubric_id) ||
    Math.min(h.outcome_counts.total_questions, anchor.outcome_counts.total_questions) >= 45
  )) : [];
  const later = all.slice(end);
  const oral = history.data.filter((h) => h.input_kind === "voice" && !isPartialCounts(h.outcome_counts));
  const labels = chartLabels(papers);
  const prev = row.previous;
  return (
    <div className="space-y-3">
      {papers.length >= 2 ? (
        <>
          <LineChart
            series={[{ name: "Score", series: 1, points: papers.map((p, i) => ({ x: labels[i], y: p.pct })) }]}
            yDomain={[0, 100]}
            unit="%"
            band={papers.map((_, i) => ({ x: labels[i], lo: 55, hi: 70 }))}
          />
          <p className="text-xs text-fg-muted">
            Shaded: the 55 to 70% needs-attention band. Each point is a comparable complete paper with the same subjects and total marks
            {scoped && later.length ? ", up to the latest in this filter" : ""}.
          </p>
          {prev && !prev.comparable && row.latest ? (
            <p className="text-xs text-fg-muted">
              Not counted as a trend: the paper before, {previousKind(prev)}, is a different kind of test from{" "}
              {shortOf(row.latest)} ({plural(row.latest.questions, "question")}, {fmtMarks(row.latest.total_marks)} marks).
            </p>
          ) : null}
        </>
      ) : papers.length === 1 ? (
        <p className="text-sm text-fg">
          <Link href={reportHref(staff, papers[0].submission_id)} className={cn(link, "text-base font-semibold tabular-nums")}>
            {pct0(papers[0].pct)}
          </Link>{" "}
          on {papers[0].rubric_name} ({fmtMarks(papers[0].score)}/{fmtMarks(papers[0].total_marks)}, uploaded{" "}
          {fmtDay(papers[0].date)}). <span className="text-fg-muted">The trend appears after the next paper.</span>
        </p>
      ) : (
        <p className="text-sm text-fg-muted">No complete test yet.</p>
      )}
      {later.length > 0 ? (
        <Notice tone="info">
          {later.length === 1 ? "A newer paper is" : `${later.length} newer papers are`} outside this filter:{" "}
          {later.map((p, i) => (
            <span key={p.submission_id}>
              {i ? ", " : ""}
              <Link href={reportHref(staff, p.submission_id)} className={link}>
                {shortTest(p.rubric_name)} {pct0(p.pct)}
              </Link>{" "}
              (uploaded {fmtDay(p.date)})
            </span>
          ))}
          .
        </Notice>
      ) : null}
      {listed.length > 1 ? (
        <ol className="border-y border-border-soft text-dense" aria-label="Papers, newest first">
          {[...listed].reverse().map((p) => (
            <li key={p.submission_id} className="border-b border-border-soft last:border-b-0">
              <Link
                href={reportHref(staff, p.submission_id)}
                className="flex min-h-11 items-center gap-3 px-1 py-1.5 transition-colors duration-150 ease-out hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                <span className="w-14 shrink-0 tabular-nums text-fg-muted">{fmtDay(p.date)}</span>{" "}
                <span className="min-w-0 flex-1 truncate text-fg" title={`${p.rubric_name} ${p.rubric_version}`}>
                  {shortTest(p.rubric_name)}
                  {!papers.includes(p) ? <span className="block text-xs text-fg-muted">Different paper, left out of the trend</span> : null}
                </span>
                {/* The spaces keep the link text readable ("−5/120 0%", not "−5/1200%"); flex hides them. */}
                <span className="shrink-0 tabular-nums text-fg-muted">
                  {fmtMarks(p.score)}/{fmtMarks(p.total_marks)}
                </span>{" "}
                <span className="w-10 shrink-0 text-right font-medium tabular-nums text-heading">{pct0(p.pct)}</span>
                {p.submission_id === row.latest?.submission_id ? <span className="sr-only">(latest in scope)</span> : null}
                <ChevronRight className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
              </Link>
            </li>
          ))}
        </ol>
      ) : null}
      {incomplete.length > 0 ? (
        <ul className="border-y border-border-soft text-dense" aria-label="Incomplete attempts">
          {[...incomplete].reverse().map((p) => (
            <li key={p.submission_id} className="border-b border-border-soft py-2 last:border-b-0">
              <Link href={reportHref(staff, p.submission_id)} className={link}>
                Incomplete attempt ({p.outcome_counts.attempted ?? 0}/{p.outcome_counts.total_questions - (p.outcome_counts.bonus ?? 0)})
              </Link>
              <span className="ml-2 text-xs text-fg-muted">{shortTest(p.rubric_name)}, {fmtDay(p.date)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {oral.length > 0 ? (
        <details className="border-y border-border-soft text-dense">
          <summary className={cn("flex min-h-11 cursor-pointer items-center font-medium text-fg hover:text-heading", focusRing)}>
            Oral checks ({oral.length}), not counted in the trend
          </summary>
          <ul className="border-t border-border-soft">
            {oral.map((p) => (
              <li key={p.submission_id} className="flex min-h-11 items-center gap-3 border-b border-border-soft px-1 py-1.5 last:border-b-0">
                <span className="w-14 shrink-0 tabular-nums text-fg-muted">{fmtDay(p.date)}</span>
                <Link href={reportHref(staff, p.submission_id)} className={cn(link, "min-w-0 flex-1 truncate font-normal")}>
                  {p.rubric_name}
                </Link>
                <span className="shrink-0 tabular-nums text-fg-muted">
                  {fmtMarks(p.score)}/{fmtMarks(p.total_marks)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function ActionsLogged({
  actions,
  onRetry,
}: {
  actions: Load<InterventionRecord[]> | null;
  onRetry: () => void;
}) {
  const [allActionsFor, setAllActionsFor] = useState<string | null>(null);
  if (!actions) return <Loading what="actions" />;
  if ("error" in actions) return <ErrorState what="Could not load the actions." onRetry={onRetry} detail={actions.error} />;
  if (actions.data.length === 0) return <p className="text-sm text-fg-muted">No action logged for this student yet.</p>;
  const showAll = allActionsFor === actions.key;
  return (
    <>
      <ul className="border-y border-border-soft">
        {(showAll ? actions.data : actions.data.slice(0, 5)).map((a) => (
          <li key={a.id} className="border-b border-border-soft py-2 text-dense last:border-b-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium text-heading">{a.topic}</span>
              <span className="text-fg-muted">{KIND_LABELS[a.kind]}</span>
              <OutcomeChip status={a.outcome_status} change={a.outcome?.mastery_change ?? null} className="ml-auto" />
            </p>
            <p className="mt-0.5 text-fg">{a.action}</p>
            <p className="mt-0.5 text-xs text-fg-muted">
              {fmtDay(a.applied_at)}, by {a.applied_by}
              {a.hours ? `, ${fmtMarks(a.hours)} h` : ""}
            </p>
            {a.outcome ? (
              <p className="mt-0.5 text-xs tabular-nums text-fg-muted">
                Mastery {pct0(a.outcome.baseline_mastery)} to {pct0(a.outcome.follow_up_mastery)} on{" "}
                {shortTest(a.outcome.follow_up_test)} ({fmtDelta(a.outcome.mastery_change)} points)
              </p>
            ) : a.outcome_status === "pending" ? (
              <p className="mt-0.5 text-xs text-fg-muted">Measured on the next paper that covers {a.topic}.</p>
            ) : null}
          </li>
        ))}
      </ul>
      {actions.data.length > 5 ? <button type="button" className={cn(btn.secondary, "mt-2")} aria-expanded={showAll} onClick={() => setAllActionsFor(showAll ? null : actions.key)}>{showAll ? "Show fewer" : `View all ${actions.data.length} actions`}</button> : null}
      <p className="mt-2 text-xs text-fg-muted">{EFFECT_CAVEAT}</p>
    </>
  );
}

/** Everything about one student, one click from the roster: why the status, trend, latest paper,
 * weakest chapters, nudges, logged actions and the estimated study focus. */
export function StudentDrawer({
  row,
  scoped,
  versioned,
  onClose,
  onLog,
  refreshKey,
}: {
  row: RosterRow | null;
  /** A batch or test filter is on: the latest paper is the latest in that filter. */
  scoped: boolean;
  /** Test names with 2+ versions in scope (their version is shown). */
  versioned: Set<string>;
  onClose: () => void;
  onLog: (target: LogTarget) => void;
  /** Changes after an action is logged, so the actions list reloads. */
  refreshKey: number;
}) {
  const staff = useStaffRoutes();
  const ref = row?.student_ref ?? "";
  const demo = row?.is_demo ?? false;
  const key = `${demo ? "d" : "r"}:${ref}`;
  const [historyNonce, setHistoryNonce] = useState(0);
  const [actionsNonce, setActionsNonce] = useState(0);
  const historyKey = `${key}#${historyNonce}`;
  const actionsKey = `${key}#${actionsNonce}#${refreshKey}`;
  const [history, setHistory] = useState<Load<HistoryEntry[]> | null>(null);
  const [actions, setActions] = useState<Load<InterventionRecord[]> | null>(null);
  const [whatsApp, setWhatsApp] = useState(false);
  const [allWeakFor, setAllWeakFor] = useState<string | null>(null);

  useEffect(() => {
    if (!ref) return;
    let cancelled = false;
    getStudentHistory(ref, demo)
      .then((data) => !cancelled && setHistory({ key: historyKey, data: Array.isArray(data) ? data : [] }))
      .catch((err) => !cancelled && setHistory({ key: historyKey, error: errorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [ref, demo, historyKey]);

  useEffect(() => {
    if (!ref) return;
    let cancelled = false;
    getInterventions({ student_ref: ref })
      .then(
        (data) =>
          !cancelled &&
          setActions({ key: actionsKey, data: (Array.isArray(data) ? data : []).filter((a) => a.is_demo === demo) }),
      )
      .catch((err) => !cancelled && setActions({ key: actionsKey, error: errorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [ref, demo, actionsKey]);

  const latest = row?.latest ?? null;
  const currentHistory = history?.key === historyKey ? history : null;
  const currentActions = actions?.key === actionsKey ? actions : null;
  // Lowest first; of equal scores the chapter with more questions first (a 4-question 0% before a 1-question 0%).
  const weakAll = (row?.topics ?? []).filter((t) => t.mastery < WEAK_MASTERY).sort((a, b) => a.mastery - b.mastery || b.n - a.n);
  const allWeak = allWeakFor === key;
  const weak = allWeak ? weakAll : weakAll.slice(0, WEAK_SHOWN);
  const nm = row?.negative_marking ?? null;
  const actionCount = currentActions && "data" in currentActions ? currentActions.data.length : row?.actions.count ?? 0;

  return (
    <Modal
      open={row !== null}
      onClose={onClose}
      variant="drawer"
      className="max-w-full sm:max-w-[480px]"
      eyebrow={row ? `${row.batch.name}${row.batch.faculty_lead ? `, lead ${row.batch.faculty_lead}` : ""}` : undefined}
      title={row?.student_name ?? "Student"}
      description={
        row ? (
          <>
            <span className="font-mono text-xs">{row.student_ref}</span>
            {row.is_demo ? <span className="ml-2 text-xs text-fg-muted">Synthetic demo record</span> : null}
            {looksLikeFileName(row.student_name) ? (
              <span className="mt-0.5 block text-xs text-warning">Name taken from the uploaded file. Fix it on the report.</span>
            ) : null}
          </>
        ) : undefined
      }
    >
      {row ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {latest ? <UrgencyBadge urgency={latest.urgency} reasons={latest.urgency_reasons} /> : null}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {latest ? (
                <button type="button" className={btn.secondary} onClick={() => onLog({ row })}>
                  <PenLine className="size-4" strokeWidth={1.75} aria-hidden />
                  Log intervention
                </button>
              ) : null}
              {latest ? (
                <Link href={reportHref(staff, latest.submission_id)} className={btn.primary}>
                  Open report
                </Link>
              ) : row.pending ? (
                <Link href={reportHref(staff, row.pending.submission_id)} className={btn.primary}>
                  Open the sheet
                </Link>
              ) : null}
              {latest ? (
                <Popover
                  label={<span className="sr-only">More</span>}
                  srLabel="More actions"
                  icon={<MoreHorizontal className="size-4" strokeWidth={1.75} aria-hidden />}
                  buttonClassName={cn(btn.secondary, "px-2.5")}
                  chevron={false}
                >
                  {(close) => (
                    <>
                      <a href={reportPdfUrl(latest.submission_id)} className={menuItem} onClick={close}>
                        <FileDown className="size-4 text-fg-muted" strokeWidth={1.75} aria-hidden />
                        Report PDF
                      </a>
                      <button
                        type="button"
                        className={menuItem}
                        onClick={() => {
                          close();
                          setWhatsApp(true);
                        }}
                      >
                        <MessageCircle className="size-4 text-fg-muted" strokeWidth={1.75} aria-hidden />
                        Send on WhatsApp (simulated)
                      </button>
                    </>
                  )}
                </Popover>
              ) : null}
            </div>
          </div>

          {row.pending ? (
            <Notice tone="warn">
              {latest ? "A newer sheet" : "A sheet"} (uploaded {fmtDay(row.pending.date)}) is{" "}
              {row.pending.status === "HUMAN_REVIEW_REQUIRED" ? "Needs your check" : row.pending.status === "FAILED" ? "failed" : "being marked"}
              .{" "}
              <Link href={reportHref(staff, row.pending.submission_id)} className={link}>
                Open it
              </Link>
            </Notice>
          ) : null}

          {latest ? (
            <Section title="Why this status" icon={Info}>
              <ul className="list-disc space-y-1 pl-5 text-dense text-fg">
                {latest.urgency_reasons.slice(0, 3).map((r) => (
                  <li key={r} title={r.length >= 180 ? r : undefined}>
                    {clipReason(r)}
                  </li>
                ))}
              </ul>
              {latest.questions < SMALL_TEST_QUESTIONS ? (
                <p className="mt-1 text-xs text-warning">
                  Based on a small test ({plural(latest.questions, "question")}), so read the status with care.
                </p>
              ) : null}
            </Section>
          ) : null}

          <Section title="Score trend" icon={ChartLine}>
            <ScoreTrend row={row} history={currentHistory} scoped={scoped} onRetry={() => setHistoryNonce((n) => n + 1)} />
          </Section>

          {latest ? (
            <Section
              icon={FileText}
              title={scoped ? "Latest paper in this filter" : "Latest paper"}
              aside={
                <span className="text-xs tabular-nums text-fg-muted">
                  {fmtMarks(latest.score)}/{fmtMarks(latest.total_marks)}, {pct0(latest.pct)}
                </span>
              }
            >
              <p className="mb-2 text-dense text-fg-muted">
                {testLabel(latest.test_name, latest.test_version, versioned)}, uploaded {fmtDay(latest.date)},{" "}
                {plural(latest.questions, "question")}. {latest.release_status === "RELEASED" ? "Released." : "Not released."}
              </p>
              {row.subjects.length > 0 ? (
                <BarList
                  unit="%"
                  items={row.subjects.map((s) => ({
                    label: `${s.subject} ${fmtMarks(s.score)}/${fmtMarks(s.max_marks)}`,
                    value: s.pct,
                    max: 100,
                    valueLabel: pct0(s.pct),
                  }))}
                />
              ) : null}
              {nm ? (
                <div className="mt-4 space-y-2 border-t border-border-soft pt-3">
                  <p
                    className={cn(
                      "text-dense font-medium",
                      nm.verdict !== "ok" ? "text-warning" : nm.risky_topics.length ? "text-fg" : "text-success",
                    )}
                  >
                    Exam technique: {nm.headline || VERDICT_TEXT[nm.verdict]}
                  </p>
                  <dl className="grid grid-cols-2 gap-2 min-[420px]:grid-cols-4">
                    <Stat label="Attempted" value={`${nm.attempted}/${nm.items}`} />
                    <Stat label="Accuracy" value={nm.accuracy === null ? "—" : pct0(nm.accuracy * 100)} />
                    <Stat label="Wrong" value={nm.wrong} sub={`−${marksWord(nm.marks_lost)}`} />
                    <Stat label="Blank" value={nm.blank} sub={nm.verdict === "skipping" ? "Too many skipped" : undefined} />
                  </dl>
                  <p className="line-clamp-3 text-dense text-fg" title={nm.recommendation}>
                    {nm.recommendation}
                  </p>
                  <p className="text-xs text-fg-muted">
                    Marking {nm.scheme.replace(/-/g, "−").replace(/\s+/g, "")}, break-even accuracy {Math.round(nm.break_even * 100)}%.
                    {nm.risky_topics.length
                      ? ` Risky guessing in ${plural(nm.risky_topics.length, "chapter")}: ${nm.risky_topics.slice(0, 3).join(", ")}${
                          nm.risky_topics.length > 3 ? ` and ${nm.risky_topics.length - 3} more` : ""
                        }.`
                      : ""}
                  </p>
                </div>
              ) : null}
            </Section>
          ) : null}

          {latest ? (
            <Section
              icon={BookOpen}
              title="Weakest chapters"
              aside={
                <span className="text-xs tabular-nums text-fg-muted">
                  {weakAll.length > weak.length ? `${weak.length} of ${weakAll.length}` : weakAll.length} below {WEAK_MASTERY}%
                </span>
              }
            >
              {weak.length === 0 ? (
                <p className="text-sm text-fg-muted">No chapter below {WEAK_MASTERY}% on the latest paper.</p>
              ) : (
                <ul className="border-y border-border-soft">
                  {weak.map((t) => (
                    <li key={t.topic} className="flex items-center gap-3 border-b border-border-soft py-1 pl-1 text-dense last:border-b-0">
                      <span
                        className="min-w-0 flex-1 truncate text-fg"
                        title={t.subject_level ? `${t.subject}: whole-subject score (the paper had no chapter tags)` : t.subject}
                      >
                        {t.topic}
                        {t.subject_level ? <span className="ml-1 text-xs text-fg-muted">(whole subject)</span> : null}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-fg-muted">{plural(t.n, "Q", "Qs")}</span>
                      <span aria-hidden className="relative hidden h-1.5 w-14 shrink-0 rounded-tag bg-border-soft sm:block">
                        {t.mastery > 0 ? (
                          <span
                            className="absolute inset-y-0 left-0 rounded-tag"
                            style={{ width: `${Math.min(100, t.mastery)}%`, background: subjectColor(t.subject) }}
                          />
                        ) : null}
                      </span>
                      <span className="w-9 shrink-0 text-right font-medium tabular-nums text-heading">{pct0(t.mastery)}</span>
                      <button
                        type="button"
                        onClick={() => onLog({ row, topic: t.topic })}
                        className={iconBtn}
                        aria-label={`Log intervention on ${t.topic}`}
                        title={`Log intervention on ${t.topic}`}
                      >
                        <PenLine className="size-4" strokeWidth={1.75} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {weakAll.length > WEAK_SHOWN ? (
                <button
                  type="button"
                  onClick={() => setAllWeakFor(allWeak ? null : key)}
                  className={cn(link, "mt-1 inline-flex min-h-11 items-center text-dense")}
                  aria-expanded={allWeak}
                >
                  {allWeak ? `Show the weakest ${WEAK_SHOWN}` : `Show all ${weakAll.length}`}
                </button>
              ) : null}
            </Section>
          ) : null}

          {latest && row.nudges.length > 0 ? (
            <Section title="Teaching nudges" icon={Lightbulb}>
              <ul className="border-y border-border-soft">
                {row.nudges.slice(0, 3).map((n, i) => (
                  <li key={`${n.label}-${i}`} className="border-b border-border-soft py-2 text-dense last:border-b-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className={tag(PRIORITY_TONE[n.priority] ?? "neutral")}>{PRIORITY_WORD[n.priority] ?? n.priority}</span>
                      <span className="font-medium text-heading">{n.label}</span>
                    </p>
                    <p className="mt-0.5 text-fg">{n.text}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {n.question_refs.slice(0, 4).map((q) => (
                        <Link key={q} href={reportHref(staff, latest.submission_id, `q-${q}`)} className={cn(link, "text-xs")}>
                          Q{q}
                        </Link>
                      ))}
                      {n.topic ? (
                        <button
                          type="button"
                          onClick={() => onLog({ row, topic: n.topic, nudge: n })}
                          className={cn(link, "ml-auto inline-flex min-h-11 items-center text-xs sm:min-h-0")}
                        >
                          Log as action
                        </button>
                      ) : null}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          <Section title={`Actions Logged (${actionCount})`} icon={ListChecks}>
            <ActionsLogged actions={currentActions} onRetry={() => setActionsNonce((n) => n + 1)} />
          </Section>

          <Section title="Pending actions" icon={ListTodo}>
            {/* What the student kept for later from their reports (and what staff added to their plan), by date. */}
            <PendingActions studentKey={row.student_ref} panel={false} readOnly />
          </Section>

          {latest && row.focus.length > 0 ? (
            <section className="border-t border-border-soft pt-4">
              <details className="group">
                <summary
                  className={cn(
                    "flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-2 text-sm font-semibold text-heading hover:underline [&::-webkit-details-marker]:hidden",
                    focusRing,
                  )}
                >
                  <ChevronRight
                    className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  Study focus, top {row.focus.length}
                </summary>
                <p className="mt-1 text-xs text-fg-muted">
                  Estimated, not measured: the possible gain is on the full 720-mark NEET exam, not on this test.
                </p>
                <ol className="mt-2 space-y-1 text-dense text-fg">
                  {row.focus.map((f) => (
                    <li key={f.topic} className="flex items-center gap-2">
                      <span className="w-5 shrink-0 tabular-nums text-fg-muted">{f.rank}.</span>
                      <span className="min-w-0 flex-1 truncate">{f.topic}</span>
                      {f.projected_gain_marks !== null ? (
                        <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                          up to +{fmtMarks(f.projected_gain_marks)} of 720
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          ) : null}

          {latest ? (
            <WhatsAppDialog
              open={whatsApp}
              onClose={() => setWhatsApp(false)}
              submissionIds={[latest.submission_id]}
              studentName={row.student_name}
              testName={latest.test_name}
            />
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
